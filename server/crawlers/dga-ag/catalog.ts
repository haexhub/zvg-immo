import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parseAreaValue } from '~/server/utils/extract/sizes'
import { readCappedBody } from '~/server/utils/extract/public-fetch'
import { BASE_URL, UA } from './constants'

// The public auction catalogs are the only anonymous source for plot size,
// living area, year built and the object description; detail pages only carry
// a location text. Every detail page deep-links the object's catalog page.

const exec = promisify(execFile)
const FETCH_TIMEOUT_MS = 60_000
const CACHE_TTL_MS = 30 * 60_000
const MAX_CATALOG_BYTES = 150 * 1024 * 1024
/** Entries of single-object pages run over up to three pages. */
const PAGES_PER_ENTRY = 3

const END_RE = /Mindestgebot:?\s*€\s*([\d.]+)[^\n]*\n?/g
const BODY_START_RE = /^\s*(?:Lage\s*:|Objekt(?:beschreibung)?\s*:|Grundstück(?:sgröße)?\s*:|Wohnfläche\s*:)/m
const LABEL_RE = /^(?:Lage|Objekt|Objektbeschreibung|Grundstück|Grundstücksgröße|Wohnfläche|Wohn-\/Nutzfläche|Nutzfläche|Energieausweis|Jahresmiete[^:]*|Jahrespacht|Miete[^:]*|Hausgeld[^:]*|Mindestgebot)\s*:/
/** Title or heading of a unit that only owns a share of the parcel. */
const SHARED_OWNERSHIP_RE = /(?:Eigentums|Terrassen|Dachgeschoss|Penthouse|Zimmer-\p{L}*)wohnung|Miteigentum|\bMEA\b|Teileigentum|\b(?:WE|TE)-Nr/iu

export interface CatalogFacts {
  description: string
  landAreaSqm: number | null
  livingAreaSqm: number | null
}

export interface CatalogObject {
  title: string | null
  address: string | null
  startingBid?: number | null
}

/** The part of the catalog text describing this object: it ends with the
 *  object's "Mindestgebot" and names its postcode. Pages may hold several
 *  objects, so anything ambiguous yields null. */
export function findCatalogEntry(text: string, object: CatalogObject): string | null {
  const postcode = object.address?.match(/\b\d{5}\b/)?.[0]
  if (!postcode) return null
  const entries: { text: string; price: number }[] = []
  let start = 0
  for (const match of text.matchAll(END_RE)) {
    const end = match.index + match[0].length
    entries.push({ text: text.slice(start, end), price: Number(match[1]!.replace(/\./g, '')) })
    start = end
  }
  const street = object.address?.split(',')[0]?.match(/^\p{L}{5,}/u)?.[0]
  const local = entries.filter((e) => e.text.includes(postcode))
  // List and catalog occasionally disagree on the postcode.
  if (local.length === 0 && street) {
    const same = entries.filter((e) => e.price === object.startingBid && e.text.includes(street))
    return same.length === 1 ? same[0]!.text : null
  }
  const priced = local.filter((e) => e.price === object.startingBid)
  if (priced.length === 1) return priced[0]!.text
  // The limit is lowered for some post-auction sales: fall back to the street.
  const byStreet = street ? local.filter((e) => e.text.includes(street)) : []
  return byStreet.length === 1 ? byStreet[0]!.text : null
}

function cleanBody(body: string): string {
  return body
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    // Page footers, map credits and bare page numbers.
    .filter((line) => line && !/^(?:\d+\s+)?(?:\*|©|Gebote abgeben|Luftbilddaten)|zzgl\. Auktion|^\d+$/.test(line))
    .reduce((out, line) => {
      if (!out) return line
      if (LABEL_RE.test(line)) return `${out}\n${line}`
      if (/\p{L}[-\u00ad]$/u.test(out) && /^\p{Ll}/u.test(line)) return out.slice(0, -1) + line
      return `${out} ${line}`
    }, '')
}

function labeledArea(text: string, label: string): number | null {
  const match = text.match(
    new RegExp(`(?<![-/\\p{L}])${label}:\\s*(?:\\d+ WE (?:mit )?)?(?:(?:insg\\.|insgesamt|ca\\.|rd\\.)\\s*)*([\\d.,]+\\s*(?:m²|ha))`, 'u'),
  )
  return match ? parseAreaValue(match[1]!) : null
}

export function parseCatalogEntry(entry: string, title: string | null): CatalogFacts | null {
  const bodyStart = entry.search(BODY_START_RE)
  if (bodyStart < 0) return null
  const description = cleanBody(entry.slice(bodyStart))
  const sharedOwnership = SHARED_OWNERSHIP_RE.test(`${title ?? ''}\n${entry.slice(0, bodyStart)}`)
  return {
    description,
    landAreaSqm: sharedOwnership ? null : labeledArea(description, 'Grundstück(?:sgröße)?'),
    livingAreaSqm: labeledArea(description, 'Wohnfläche'),
  }
}

const downloads = new Map<string, { at: number; bytes: Promise<Buffer> }>()

async function download(url: string): Promise<Buffer> {
  // The link comes from the crawled page: never follow it to another host.
  if (new URL(url).origin !== BASE_URL) throw new Error(`dga-ag.de catalog on a foreign host: ${url}`)
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`dga-ag.de catalog HTTP ${res.status} for ${url}`)
  const bytes = await readCappedBody(res, MAX_CATALOG_BYTES)
  if (!bytes) throw new Error(`dga-ag.de catalog is empty or too large: ${url}`)
  return bytes
}

/** One download serves all objects of a catalog within a run. */
function loadCatalog(url: string): Promise<Buffer> {
  for (const [key, entry] of downloads) {
    if (Date.now() - entry.at > CACHE_TTL_MS) downloads.delete(key)
  }
  let cached = downloads.get(url)
  if (!cached) {
    cached = { at: Date.now(), bytes: download(url) }
    downloads.set(url, cached)
    cached.bytes.catch(() => downloads.delete(url))
  }
  return cached.bytes
}

/** Text of the catalog pages starting at the URL's `#page=N` anchor. */
export async function readCatalogPages(pdfUrl: string): Promise<string | null> {
  const [url, anchor] = pdfUrl.split('#')
  const page = Number(anchor?.match(/^page=(\d+)$/)?.[1])
  if (!url || !page) return null
  const dir = await mkdtemp(join(tmpdir(), 'zvg-dga-catalog-'))
  try {
    const input = join(dir, 'catalog.pdf')
    await writeFile(input, await loadCatalog(url))
    const range = ['-f', String(page), '-l', String(page + PAGES_PER_ENTRY - 1)]
    const { stdout } = await exec('pdftotext', ['-layout', ...range, input, '-'], {
      timeout: 30_000,
      maxBuffer: 5 * 1024 * 1024,
    })
    return stdout
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
