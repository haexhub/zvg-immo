import { load } from 'cheerio'
import type { Attachment, Auction } from '~/types/auction'
import { EE_BASE, LIST_PATHS, COUNTRY, UA, DETAIL_CONCURRENCY } from './constants'
import { parseEeFacts } from './facts'
import { clean, parseEeDateTime, parseEePrice, stripAnnouncementHtml } from './text'

const MAX_LIST_PAGES = 20

function mergeCookies(existing: string, setCookieHeaders: string[]): string {
  const jar = new Map<string, string>(
    existing
      .split('; ')
      .filter(Boolean)
      .map((c) => {
        const eq = c.indexOf('=')
        return [c.slice(0, eq), c.slice(eq + 1)] as [string, string]
      }),
  )
  for (const entry of setCookieHeaders) {
    const pair = (entry.split(';')[0] ?? '').trim()
    const eq = pair.indexOf('=')
    if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1))
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

/** The list view exposes no clean detail fields (address, dates) — only a
 *  live countdown widget — so pagination here only harvests okids; every
 *  field is scraped from the per-lot detail page instead. */
async function fetchListIds(listPath: string): Promise<{ ids: string[]; complete: boolean }> {
  const seen = new Set<string>()
  let cookies = ''
  // Only the walk reaching its natural end proves nothing is missing: a failed
  // page and the page cap both leave it incomplete.
  let complete = false

  for (let page = 1; page <= MAX_LIST_PAGES; page++) {
    const headers: Record<string, string> = {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'et,en;q=0.9',
    }
    if (cookies) headers['Cookie'] = cookies

    const res = await fetch(`${EE_BASE}${listPath}&onpage=50&page=${page}`, {
      headers,
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) {
      if (seen.size === 0) throw new Error(`oksjonikeskus.ee list fetch failed: ${res.status}`)
      // Keep the pages already harvested, but the lots on the remaining pages
      // are missing — the run must not read as complete.
      console.warn(`[oksjonikeskus] list page ${page} failed: HTTP ${res.status}`)
      break
    }
    const setCookie = res.headers.getSetCookie?.() ?? []
    if (setCookie.length > 0) cookies = mergeCookies(cookies, setCookie)

    const html = await res.text()
    // Result links carry the search's varaliik; the "new auctions" sidebar
    // (vehicles included) does not.
    const ids = [...html.matchAll(/okid=(\d+)&(?:amp;)?varaliik=KI/g)].map((m) => m[1]!)
    const before = seen.size
    for (const id of ids) seen.add(id)
    if (seen.size === before) {
      complete = true
      break
    }
  }

  return { ids: [...seen], complete }
}

async function fetchListedIds(): Promise<{ ids: string[]; complete: boolean }> {
  const ids = new Set<string>()
  let complete = true
  for (const path of LIST_PATHS) {
    const result = await fetchListIds(path)
    for (const id of result.ids) ids.add(id)
    complete &&= result.complete
  }
  return { ids: [...ids], complete }
}

/** The lot's own gallery, full size: the lightbox data. Other images on the
 *  page are sidebar teasers of other lots. */
function extractPhotos(html: string): string[] {
  const data = html.match(/var lightGalleryData\s*=\s*(\[[\s\S]*?\]);/)?.[1]
  if (!data) return []
  let images: { src?: string }[]
  try {
    images = JSON.parse(data) as { src?: string }[]
  } catch {
    // One lot's broken gallery must not fail the whole crawl.
    return []
  }
  const paths = images.map((image) => image.src)
  return [...new Set(paths.filter((src): src is string => !!src && src.startsWith('/media/')))]
    .map((src) => `${EE_BASE}${src}`)
}

function extractInfoTable($: ReturnType<typeof load>): Map<string, string> {
  const info = new Map<string, string>()
  $('tr').each((_, tr) => {
    const $tr = $(tr)
    const $labelCell = $tr.children('td, th').first()
    const strongText = $labelCell.find('strong').first().text()
    const label = strongText.replace(':', '').trim().toLowerCase()
    if (!label) return
    const $valueCell = $labelCell.next('td, th')
    if ($valueCell.length === 0) return
    const value = clean($valueCell.text())
    // Lots of several parcels repeat the rows; the first one locates the sale.
    if (value && !info.has(label)) info.set(label, value)
  })
  return info
}

export function mapDetail(id: string, html: string, platformId: string): Auction | null {
  const $ = load(html)
  const info = extractInfoTable($)

  const title = clean($('h2.bigTitle').first().text()) ?? ''
  const cancelled = title.toLowerCase().includes('peatatud')

  const { iso: auctionDateIso, label: auctionDateText } = parseEeDateTime(info.get('oksjoni lõpp') ?? null)

  const linnVald = info.get('linn / vald')
  const aadressRaw = info.get('aadress')
  const address =
    aadressRaw && linnVald && !aadressRaw.includes(linnVald)
      ? `${linnVald}, ${aadressRaw}`
      : (aadressRaw ?? linnVald ?? null)

  // Only the starting price is published ("alghind"), which drops in repeat
  // auctions: it is not a market value.
  const startingBid = parseEePrice(info.get('alghind oksjonil') ?? null)

  const announcementHtml = $('.announcement-body').first().html()
  const announcement = announcementHtml ? stripAnnouncementHtml(announcementHtml) || null : null
  const kataster = info.get('katastritunnus')
  const description =
    [kataster ? `Katasternummer: ${kataster}` : null, announcement].filter(Boolean).join('\n') ||
    null

  const photoUrls = extractPhotos(html)
  const thumbnailUrl = photoUrls[0] ?? null

  const detailUrl = `${EE_BASE}/oksjon/view/?okid=${id}`
  const pdfUrlUpstream = `${EE_BASE}/oksjon/dopdf/?okid=${id}`
  /** dopdf serves the official notice PDF without cookies/Referer, so the
   *  upstream URL doubles as proxyUrl (same pattern as dk/fi). */
  const attachments: Attachment[] = [
    {
      kind: 'announcement',
      label: 'Enampakkumise teade (PDF)',
      filename: `oksjon-${id}.pdf`,
      sizeBytes: null,
      fileId: id,
      proxyUrl: pdfUrlUpstream,
    },
  ]

  return {
    platform: platformId,
    country: COUNTRY,
    region: '',
    externalId: id,
    caseNumber: info.get('reg. osa nr') ?? '',
    authority: info.get('oksjoni korraldaja') ?? '',
    title: title || null,
    address,
    marketValueEur: null,
    marketValueText: null,
    startingBid,
    auctionDateIso,
    auctionDateText,
    cancelled,
    sourceUpdatedIso: null,
    pdfUrl: pdfUrlUpstream,
    detailUrl,
    pdfUrlUpstream,
    detailUrlUpstream: detailUrl,
    attachments,
    description,
    photoCount: photoUrls.length,
    thumbnailUrl,
    photoUrls,
    ...parseEeFacts(title, announcement),
  }
}

export async function fetchAllListings(
  platformId: string,
): Promise<{ auctions: Auction[]; total: number | null; complete: boolean }> {
  const { ids, complete: listComplete } = await fetchListedIds()
  if (ids.length === 0) return { auctions: [], total: 0, complete: listComplete }

  const htmls: (string | null)[] = new Array(ids.length).fill(null)
  let failedDetails = 0
  let cursor = 0
  async function worker() {
    while (cursor < ids.length) {
      const i = cursor++
      const id = ids[i]
      if (!id) continue
      try {
        const res = await fetch(`${EE_BASE}/oksjon/view/?okid=${id}`, {
          headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(20_000),
        })
        // 404/410: the lot was withdrawn after the list page was read — gone,
        // not missing from this run, so it must not mark the run incomplete.
        if (res.status === 404 || res.status === 410) {
          await res.body?.cancel().catch(() => undefined)
          continue
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        htmls[i] = await res.text()
      } catch (err) {
        failedDetails++
        console.warn(`[oksjonikeskus] detail okid=${id} failed: ${(err as Error).message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: DETAIL_CONCURRENCY }, worker))

  const auctions = ids
    .map((id, i) => (htmls[i] ? mapDetail(id, htmls[i]!, platformId) : null))
    .filter((a): a is Auction => a !== null)

  // A lot whose detail page failed is missing from this run, not gone.
  return { auctions, total: auctions.length, complete: listComplete && failedDetails === 0 }
}
