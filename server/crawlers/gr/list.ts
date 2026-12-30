import { load } from 'cheerio'
import type { Auction } from '~/types/auction'
import { ensureAuctionIdentity } from '~/server/utils/auction-identity'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import { SITEMAP_URL, COUNTRY, UA, DETAIL_CONCURRENCY } from './constants'
import { clean, parseGrDateTime, parseGrPrice } from './text'
import { grAreas } from './facts'

const FETCH_RETRIES = 2
/** Above this many failures the site is down, and retrying would take hours. */
const MAX_SECOND_PASS = 100

/** Retries transient failures (timeout, network error, 5xx, 429 rate limit)
 *  so a blip on one of the ~7.5k detail fetches doesn't drop that lot for a
 *  whole 12h cycle. Other 4xx responses are not retried — they won't succeed
 *  on a second attempt. 404/410 resolve to null: the page is gone, which
 *  callers must not mistake for a failed fetch. */
async function htmlFetch(url: string): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined
    try {
      res = await fetch(url, {
        headers: { Accept: 'text/html', 'Accept-Language': 'el,en;q=0.9', 'User-Agent': UA },
        signal: AbortSignal.timeout(20_000),
      })
      if (res.ok) return await res.text()
    } catch (err) {
      if (attempt >= FETCH_RETRIES) throw err
    }
    if (res && !res.ok) {
      if (res.status === 404 || res.status === 410) {
        await res.arrayBuffer().catch(() => {})
        return null
      }
      if (res.status < 500 && res.status !== 429) throw new Error(`eauction24.gr ${url}: HTTP ${res.status}`)
      if (attempt >= FETCH_RETRIES) throw new Error(`eauction24.gr ${url}: HTTP ${res.status}`)
      await res.arrayBuffer().catch(() => {}) // drain body to avoid socket leak on retried 5xx
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt))
  }
}

/** auctions.xml enumerates every currently active lot (the site's own listing
 *  page reports the same count as this sitemap's size); listings.xml is a
 *  different, ordinary for-sale property feed (/listing/…) and must stay
 *  untouched. */
async function fetchAuctionUrls(): Promise<string[]> {
  const xml = await htmlFetch(SITEMAP_URL)
  if (xml === null) throw new Error(`eauction24.gr ${SITEMAP_URL}: sitemap not found`)
  const urls = [...xml.matchAll(/<loc>(https:\/\/eauction24\.gr\/auction\/\d+)<\/loc>/g)].map(
    (m) => m[1]!,
  )
  return [...new Set(urls)]
}

function idFromUrl(url: string): string | null {
  return url.match(/\/auction\/(\d+)/)?.[1] ?? null
}

interface RealEstateListingLd {
  '@type'?: string
  name?: string
  description?: string
  identifier?: number | string
  image?: unknown
  mainEntity?: {
    floorSize?: { value?: number }
    address?: {
      streetAddress?: string
      addressLocality?: string
      addressRegion?: string
    }
  }
  offers?: {
    price?: number
  }
}

/** The listing's schema.org JSON-LD carries every structured field we need
 *  (address, price, description) far more reliably than scraping the
 *  Bootstrap markup — only the auction date/time has no schema.org property
 *  and is scraped separately from the `.auction-date` widget below. */
function extractRealEstateLd($: ReturnType<typeof load>): RealEstateListingLd | null {
  let found: RealEstateListingLd | null = null
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return
    try {
      const data = JSON.parse($(el).contents().text()) as RealEstateListingLd
      if (data['@type'] === 'RealEstateListing') found = data
    } catch {
      // malformed JSON-LD block — skip, other scripts on the page may still match
    }
  })
  return found
}

async function mapDetail(url: string, html: string, platformId: string): Promise<Auction | null> {
  const id = idFromUrl(url)
  if (!id) return null

  // Guarded like fr/avoventes: one lot with unexpected JSON-LD field types
  // must drop only that lot, not reject the worker's Promise.all and fail the
  // whole ~7.5k-lot crawl on every run.
  let auction: Auction | null
  try {
    auction = parseDetail(url, id, html, platformId)
  } catch (err) {
    console.warn(`[eauction24] parsing ${url} failed: ${(err as Error).message}`)
    return null
  }
  if (!auction) return null

  // Unguarded: archive persistence failures must fail the crawl (see
  // fetch-archive.ts). The identity row comes first, the capture references it.
  await ensureAuctionIdentity([auction])
  await archiveDetailCapture(
    Buffer.from(html, 'utf8'),
    { platform: platformId, country: COUNTRY, externalId: id, caseNumber: '', authority: '' },
    url,
    new Date().toISOString(),
  )
  return auction
}

function parseDetail(url: string, id: string, html: string, platformId: string): Auction | null {
  const $ = load(html)
  const ld = extractRealEstateLd($)
  if (!ld) return null

  const address_ = ld.mainEntity?.address
  const address =
    clean(address_?.streetAddress) ??
    clean([address_?.addressLocality, address_?.addressRegion].filter(Boolean).join(', '))
  const region = clean(address_?.addressRegion) ?? ''

  const dateRaw = clean($('.auction-date strong').first().text())
  const { iso: auctionDateIso, label: auctionDateText } = parseGrDateTime(dateRaw)

  // "Η ημερομηνία πλειστηριασμού έχει παρέλθει" ("the auction date has
  // passed") is shown on lots still linked from the sitemap after their date
  // elapsed without being taken down — the closest signal to "no longer an
  // active auction" this source exposes.
  const cancelled = /έχει παρέλθει/.test($.text())

  // "Τιμή εκκίνησης" / "Πρώτη Προσφορά": the first bid, not a valuation.
  const startingBid = parseGrPrice(
    typeof ld.offers?.price === 'number' ? ld.offers.price : null,
  )

  const photoUrls = [
    ...new Set(
      (Array.isArray(ld.image) ? ld.image : typeof ld.image === 'string' ? [ld.image] : []).filter(
        (src): src is string => typeof src === 'string',
      ),
    ),
  ]

  const name = clean(ld.name)
  const text = clean(ld.description)
  const areas = grAreas(name, text, ld.mainEntity?.floorSize?.value)
  const year = clean($('.auction-atttributes img[alt="calendar"]').parent().text())?.match(/^(?:1[89]|20)\d\d$/)?.[0]
  const description =
    [text, year && !text?.includes(year) ? `Έτος κατασκευής: ${year}` : null].filter(Boolean).join('\n') || null

  return {
    platform: platformId,
    country: COUNTRY,
    region,
    externalId: id,
    // eauction24.gr never publishes the notary/officer's own case number or
    // court/notary name.
    caseNumber: '',
    authority: '',
    title: name,
    address,
    marketValueEur: null,
    marketValueText: null,
    startingBid,
    currency: 'EUR',
    sourceLivingAreaSqm: areas.livingAreaSqm,
    sourceLandAreaSqm: areas.landAreaSqm,
    auctionDateIso,
    auctionDateText,
    cancelled,
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl: url,
    pdfUrlUpstream: null,
    detailUrlUpstream: url,
    attachments: [],
    description,
    photoCount: photoUrls.length,
    thumbnailUrl: photoUrls[0] ?? null,
    photoUrls,
  }
}

export async function fetchAllListings(
  platformId: string,
): Promise<{ auctions: Auction[]; total: number | null; complete: boolean }> {
  const urls = await fetchAuctionUrls()
  if (urls.length === 0) return { auctions: [], total: 0, complete: true }

  const auctions: (Auction | null)[] = new Array(urls.length).fill(null)
  const failed: number[] = []
  let firstFailure: unknown = null
  let cursor = 0
  async function fetchDetail(i: number) {
    const url = urls[i]!
    let html: string | null
    try {
      html = await htmlFetch(url)
    } catch (err) {
      failed.push(i)
      firstFailure ??= err
      return
    }
    // A sitemap entry whose page is gone (404/410) is a withdrawn lot, not
    // one missing from this run — a stale entry must not keep every run
    // incomplete and so disable staleness detection for the platform.
    if (html === null) return
    // Outside the try: mapDetail's archive persistence failures must fail
    // the crawl (see fetch-archive.ts) instead of silently dropping the lot.
    auctions[i] = await mapDetail(url, html, platformId)
  }
  async function worker() {
    while (cursor < urls.length) await fetchDetail(cursor++)
  }
  await Promise.all(Array.from({ length: DETAIL_CONCURRENCY }, worker))

  // Thousands of requests rarely all succeed at once: one calm second pass
  // keeps a short outage from leaving the whole run incomplete.
  if (failed.length <= MAX_SECOND_PASS) for (const i of failed.splice(0)) await fetchDetail(i)
  const failedDetails = failed.length

  // One summary line instead of one per lot: a throttled run can fail
  // thousands of details at once.
  if (failedDetails > 0) {
    console.warn(
      `[eauction24] ${failedDetails}/${urls.length} detail fetches failed, first: ${(firstFailure as Error).message}`,
    )
  }
  const result = auctions.filter((a): a is Auction => a !== null)
  // A lot whose detail page failed is missing from this run, not gone.
  return { auctions: result, total: result.length, complete: failedDetails === 0 }
}
