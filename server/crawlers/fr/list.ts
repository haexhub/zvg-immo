import { toAuctionWallClock } from '~/lib/auction-time'
import { load } from 'cheerio'
import type { Attachment, Auction } from '~/types/auction'
import { ensureAuctionIdentity } from '~/server/utils/auction-identity'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import { aggregateMarketValue } from '~/server/utils/market-value-aggregation'
import { isDwellingTitle, parseFrLandArea, parseFrLivingArea, parseFrRooms } from './areas'
import { FR_BASE, FR_LIST_REGIONS, UA, COUNTRY, DATA_PATH, ALLOWED_DATA_PATHS } from './constants'

const DETAIL_CONCURRENCY = 4
const DEFAULT_LIMIT = 5

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function absoluteUrl(href: string): string {
  return href.startsWith('http') ? href : `${FR_BASE}${href.startsWith('/') ? '' : '/'}${href}`
}

function idFromHref(href: string): string {
  return href.match(/\/(\d+)\.html/)?.[1] ?? href
}

/** French amounts are formatted like "750 000 €" (space as thousands
 *  separator, sometimes a non-breaking space). */
function parseEurAmount(text: string | null | undefined): number | null {
  if (!text) return null
  const m = text.match(/([\d\s .]+)\s*€/)
  if (!m) return null
  const n = Number(m[1]!.replace(/[\s .]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

interface ListItem {
  href: string
  city: string | null
  title: string | null
  descSnippet: string | null
  priceEur: number | null
}

interface ListPage {
  items: ListItem[]
  total: number | null
  limit: number
}

const FETCH_RETRIES = 2

/** Retries transient failures (timeout, network error, 5xx) so a single blip
 *  doesn't zero out a whole "grande région" until the next crawl cycle. 4xx
 *  responses are not retried — they won't succeed on a second attempt. */
async function htmlFetch(url: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined
    try {
      res = await fetch(url, {
        headers: { Accept: 'text/html', 'Accept-Language': 'fr,en;q=0.9', 'User-Agent': UA },
        signal: AbortSignal.timeout(20_000),
      })
      if (res.ok) return await res.text()
    } catch (err) {
      if (attempt >= FETCH_RETRIES) throw err
    }
    if (res && !res.ok) {
      if (res.status < 500) throw new Error(`licitor.com ${url}: HTTP ${res.status}`)
      if (attempt >= FETCH_RETRIES) throw new Error(`licitor.com ${url}: HTTP ${res.status}`)
      await res.arrayBuffer().catch(() => {}) // drain body to avoid socket leak on retried 5xx
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt))
  }
}

function parseListPage(html: string): ListPage {
  const $ = load(html)
  const items: ListItem[] = []

  $('.AdResults > li > a.Ad').each((_i, el) => {
    const $a = $(el)
    const href = $a.attr('href')
    if (!href) return
    const priceText = clean($a.find('.Footer .Price .PriceNumber').first().text()) || null
    items.push({
      href,
      city: clean($a.find('.Location .City').first().text()) || null,
      title: clean($a.find('.Description .Name').first().text()) || null,
      descSnippet: clean($a.find('.Description .Text').first().text()) || null,
      priceEur: parseEurAmount(priceText),
    })
  })

  const total = Number($('input[name="total"]').first().attr('value'))
  const limit = Number($('input[name="limit"]').first().attr('value'))

  return {
    items,
    total: Number.isFinite(total) ? total : null,
    limit: Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_LIMIT,
  }
}

/** Discovers every listing nationwide by paginating each of the 6 "grande
 *  région" index pages. Pagination doesn't stop by returning an empty page
 *  once past the last one (it clamps to the last valid page instead), so we
 *  must compute the page count from the `total`/`limit` fields up front
 *  rather than looping until empty. */
async function discoverListItems(): Promise<{ byHref: Map<string, ListItem>; complete: boolean }> {
  const byHref = new Map<string, ListItem>()
  let complete = true

  // Isolate failures per region: a transient error on one "grande région"
  // (timeout, HTTP 5xx) must not discard the listings already collected from
  // the others — but the run is then partial and must not read as complete,
  // or crawl_state would hide that region's listings as gone.
  for (const region of FR_LIST_REGIONS) {
    const baseUrl = `${FR_BASE}/ventes-aux-encheres-immobilieres/${region}/prochaines-ventes.html`
    try {
      const firstPage = parseListPage(await htmlFetch(baseUrl))
      for (const item of firstPage.items) byHref.set(item.href, item)

      const totalPages = firstPage.total != null ? Math.ceil(firstPage.total / firstPage.limit) : 1
      for (let page = 2; page <= totalPages; page++) {
        const page_ = parseListPage(await htmlFetch(`${baseUrl}?p=${page}`))
        for (const item of page_.items) byHref.set(item.href, item)
      }
    } catch (err) {
      complete = false
      console.error(`licitor.com: failed to fetch region "${region}"`, err)
    }
  }

  return { byHref, complete }
}

interface DetailInfo {
  externalId: string
  authority: string | null
  auctionDateIso: string | null
  auctionDateText: string | null
  title: string | null
  description: string | null
  startingBid: number | null
  address: string | null
  photos: string[]
  attachments: Attachment[]
  livingAreaSqm: number | null
  landAreaSqm: number | null
  rooms: number | null
  lat: number | null
  lng: number | null
}

/** Only same-site files in the folders robots.txt leaves open. */
function isAllowedAsset(url: string): boolean {
  const { origin, pathname } = new URL(url)
  if (origin !== new URL(FR_BASE).origin) return false
  return !pathname.startsWith(DATA_PATH) || ALLOWED_DATA_PATHS.some((p) => pathname.startsWith(p))
}

/** "Cahier des conditions de vente", "PV descriptif", "Diagnostics" buttons. */
function parseAttachments($: ReturnType<typeof load>): Attachment[] {
  return $('a[href*="/data/pub/media/annonce/"]')
    .toArray()
    .flatMap((el) => {
      const url = absoluteUrl($(el).attr('href')!)
      if (!isAllowedAsset(url)) return []
      const label = clean($(el).text()) || 'Document'
      const filename = url.split('/').pop()!
      const kind = /descriptif/i.test(label)
        ? 'appraisal'
        : /conditions de vente|cahier/i.test(label)
          ? 'announcement'
          : 'other'
      return [{ kind, label, filename, sizeBytes: null, fileId: filename, proxyUrl: url }]
    })
}

/** Sizes of the sale's only dwelling resp. only plot; several lots stay empty. */
function parseSizes(lots: Array<{ title: string; text: string }>, lotCount: number) {
  const dwellings = lots.filter((l) => isDwellingTitle(l.title))
  const [dwelling] = dwellings.length === 1 ? dwellings : []
  const titles = lots.map((l) => l.title).join(' ')
  const ownsPlot = lotCount === 1 && !/appartement|studio/i.test(titles) &&
    /maison|pavillon|villa|terrain|parcelle|propriété/i.test(titles)
  return {
    livingAreaSqm: dwelling ? parseFrLivingArea(dwelling.text) : null,
    rooms: dwelling ? parseFrRooms(dwelling.text) : null,
    landAreaSqm: ownsPlot ? parseFrLandArea(lots.map((l) => l.text).join('\n')) : null,
  }
}

function parseDetailPage(html: string, href: string): DetailInfo {
  const $ = load(html)
  const externalId = clean($('.AdContent .Number').first().text()) || idFromHref(href)
  const authority = clean($('.AdContent .Court').first().text()) || null

  const $time = $('.AdContent .Date time').first()
  const auctionDateIso = toAuctionWallClock($time.attr('datetime'), 'fr')
  const auctionDateText = clean($time.text()) || null

  const lots = $('.AddressBlock .Lot > div[class*="SousLot"]')
  const titles: string[] = []
  const lotTexts: string[] = []
  const sizeInput: Array<{ title: string; text: string }> = []
  lots.each((_i, el) => {
    const $lot = $(el)
    const title = clean($lot.find('h2').first().text())
    if (title) titles.push(title)
    $lot.find('br').replaceWith(' ')
    const desc = clean($lot.find('p').text())
    lotTexts.push([title, desc].filter(Boolean).join(' — '))
    sizeInput.push({ title, text: desc })
  })

  const lotValues: number[] = []
  $('.AddressBlock .Lot h3').each((_i, el) => {
    const text = clean($(el).text())
    if (!text) return
    const amount = parseEurAmount(text)
    if (amount != null) lotValues.push(amount)
  })
  const startingBid = aggregateMarketValue(lotValues)

  const visits = clean($('.AddressBlock .Visits').first().text()) || null
  const description = [...lotTexts, visits].filter(Boolean).join('\n') || null

  const city = clean($('.Location .City').first().text()) || null
  const $street = $('.Location .Street').first()
  $street.find('br').replaceWith(', ')
  const street = clean($street.text()) || null
  const address = [street, city].filter(Boolean).join(', ') || null

  const photos = $('.Pictures a[rel^="lightbox"]')
    .map((_i, el) => $(el).attr('href'))
    .get()
    .filter((href): href is string => Boolean(href))
    .map(absoluteUrl)
    // Enforce the robots.txt boundary, even if a future selector change
    // matches an asset elsewhere.
    .filter(isAllowedAsset)

  // The map button carries the point the notice is pinned at.
  const point = $('.Location .Map a').first().attr('href')?.match(/q=(-?\d+\.\d+),(-?\d+\.\d+)/)

  return {
    externalId,
    authority,
    auctionDateIso,
    auctionDateText,
    title: titles.join('; ') || null,
    description,
    startingBid,
    address,
    photos,
    attachments: parseAttachments($),
    ...parseSizes(sizeInput, $('.AddressBlock .Lot').length),
    lat: point ? Number(point[1]) : null,
    lng: point ? Number(point[2]) : null,
  }
}

async function fetchDetail(
  href: string,
): Promise<{ detail: DetailInfo; html: string; url: string } | null> {
  const url = new URL(absoluteUrl(href))
  if (url.origin !== new URL(FR_BASE).origin) {
    throw new Error(`Unexpected detail URL origin: ${url.origin}`)
  }
  let html: string
  let detail: DetailInfo
  try {
    html = await htmlFetch(url.toString())
    detail = parseDetailPage(html, href)
  } catch {
    return null
  }
  return { detail, html, url: url.toString() }
}

/** Unguarded by design: archive persistence failures must fail the crawl (see
 *  fetch-archive.ts). The identity row comes first, the capture references it. */
async function archiveDetail(auction: Auction, html: string, url: string): Promise<void> {
  await ensureAuctionIdentity([auction])
  await archiveDetailCapture(
    Buffer.from(html, 'utf8'),
    {
      platform: auction.platform,
      country: auction.country,
      externalId: auction.externalId,
      caseNumber: auction.caseNumber,
      authority: auction.authority,
    },
    url,
    new Date().toISOString(),
  )
}

function mapItem(item: ListItem, detail: DetailInfo | null, platformId: string): Auction {
  const externalId = detail?.externalId ?? idFromHref(item.href)
  const detailUrl = absoluteUrl(item.href)
  const photos = detail?.photos ?? []
  const attachments = detail?.attachments ?? []
  return {
    platform: platformId,
    country: COUNTRY,
    // Licitor exposes no sub-regions; the "grande région" split is internal
    // paging only. Empty string per the Auction.region contract (a code like
    // 'all' would render as a literal badge in the UI).
    region: '',
    externalId,
    // Licitor never publishes the court's own case number (no "RG n°" /
    // "répertoire général" anywhere on listing or detail pages) — the visible
    // "Annonce n°" is Licitor's own internal ad id, not a court reference, so
    // it must not be used as caseNumber (see PR #53 review lesson).
    caseNumber: '',
    authority: detail?.authority ?? 'Licitor',
    title: detail?.title ?? item.title,
    address: detail?.address ?? item.city,
    // "Mise à prix" is the starting price, not a valuation.
    marketValueEur: null,
    marketValueText: null,
    startingBid: detail?.startingBid ?? item.priceEur,
    auctionDateIso: detail?.auctionDateIso ?? null,
    auctionDateText: detail?.auctionDateText ?? null,
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl,
    pdfUrlUpstream: null,
    detailUrlUpstream: detailUrl,
    attachments,
    description: detail?.description ?? item.descSnippet,
    photoCount: photos.length,
    thumbnailUrl: photos[0] ?? null,
    ...(photos.length > 0 ? { photoUrls: photos } : {}),
    ...(detail?.livingAreaSqm != null ? { sourceLivingAreaSqm: detail.livingAreaSqm } : {}),
    ...(detail?.landAreaSqm != null ? { sourceLandAreaSqm: detail.landAreaSqm } : {}),
    ...(detail?.rooms != null ? { sourceRooms: detail.rooms } : {}),
    ...(detail?.lat != null ? { lat: detail.lat, lng: detail.lng } : {}),
  }
}

export async function fetchAllListings(
  platformId: string,
): Promise<{ auctions: Auction[]; total: number | null; complete: boolean }> {
  const { byHref, complete } = await discoverListItems()
  const entries = [...byHref.entries()]
  if (entries.length === 0) return { auctions: [], total: 0, complete }

  const auctions: Auction[] = new Array(entries.length)
  let cursor = 0
  async function worker() {
    while (cursor < entries.length) {
      const i = cursor++
      const entry = entries[i]
      if (!entry) continue
      const fetched = await fetchDetail(entry[0])
      const auction = mapItem(entry[1], fetched?.detail ?? null, platformId)
      if (fetched) await archiveDetail(auction, fetched.html, fetched.url)
      auctions[i] = auction
    }
  }
  await Promise.all(Array.from({ length: DETAIL_CONCURRENCY }, worker))

  return { auctions, total: auctions.length, complete }
}
