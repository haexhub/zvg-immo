import { load } from 'cheerio'
import type { Attachment, Auction } from '~/types/auction'
import { classifyAttachment } from '~/server/utils/classify-attachment'
import { US_BASE, US_CHANNELS, US_STATE_NAMES, COUNTRY } from './constants'
import { fetchCalendarPages, hasNoPublicListings, htmlFetch, sleep } from './channel'

// Be polite: bid4assets.com does some UA/rate-based bot mitigation (a bare
// fetch without a realistic User-Agent gets a 403). Keep concurrency low and
// pace requests out instead of firing all ~30 channel requests at once.
const CHANNEL_CONCURRENCY = 2
const REQUEST_DELAY_MS = 400

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function absoluteUrl(href: string): string {
  return href.startsWith('http') ? href : `${US_BASE}${href.startsWith('/') ? '' : '/'}${href}`
}

/** Raw shape of one row of the Kendo grid's embedded data (see
 *  extractGridRows) — a subset of the fields the live page actually sends;
 *  unused fields (BidCount, CustomClosedStatusLabel, …) are omitted. */
export interface RawRow {
  AuctionID: number
  Asset_Title: string | null
  ActualCloseTime: string | null
  MinimumBid: number | null
  /** "Pending" while the minimum bid is not fixed; MinimumBid is then 1. */
  CurrentBidString?: string | null
  DebtAmount: number | null
  CourtCase: string | null
  SheriffNumber: string | null
  Defendant: string | null
  Plaintiff: string | null
  Township: string | null
  Attorney: string | null
  Address: string | null
  IsPostponedOrStayed: boolean | null
  /** Never observed populated live (always `[]` across every sampled
   *  channel/listing — sheriff sales here don't ship property photos), but
   *  the grid schema declares the field, so it's parsed defensively in case
   *  some channel does populate it. Exact item shape unconfirmed; both plain
   *  string URLs and `{Url: string}`-style objects are handled. */
  Images?: unknown[] | null
}

interface ChannelDoc {
  url: string
  label: string
}

interface ChannelResult {
  rows: RawRow[]
  docs: ChannelDoc[]
}

/** The Kendo grid on each channel page is initialized with its full dataset
 *  inline (`kendoGrid({..., "data": {"Data": [...], "Total": N}})`) rather
 *  than via a separate AJAX call — confirmed by comparing the declared
 *  "Total" against the number of embedded rows across multiple channels
 *  (they always match, even for a page with 54 rows). So a single GET per
 *  channel is enough; no pagination requests are needed. The surrounding
 *  object isn't valid JSON as a whole (the sibling "type" field is a JS
 *  function call, not a JSON value), so the "data" sub-object is located by
 *  its literal marker and isolated via brace-matching before JSON.parse. */
function extractGridRows(html: string): RawRow[] {
  const marker = '"data":{"Data":['
  const markerIdx = html.indexOf(marker)
  if (markerIdx === -1) throw new Error('Bid4Assets listings grid marker not found')
  const objStart = markerIdx + '"data":'.length
  let depth = 0
  let end = -1
  // String-aware: a listing field (e.g. an address) could itself contain a
  // literal '{' or '}', which would desync a naive brace counter and either
  // truncate the object early or never find its end.
  let inString = false
  let escaped = false
  for (let i = objStart; i < html.length; i++) {
    const char = html[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth++
    else if (char === '}') {
      depth--
      if (depth === 0) {
        end = i + 1
        break
      }
    }
  }
  if (end === -1) throw new Error('Bid4Assets listings grid is incomplete')
  const parsed = JSON.parse(html.slice(objStart, end)) as { Data?: unknown }
  if (!Array.isArray(parsed.Data)) throw new Error('Bid4Assets listings grid has invalid data')
  return parsed.Data as RawRow[]
}

/** Each channel page links its general sale-conditions PDF (e.g. "Franklin
 *  County Sheriff Terms of Sale") directly on the listing/channel page
 *  itself — the same document is also shown on every individual auction's
 *  detail page, so fetching it once per channel (instead of once per
 *  listing) avoids an extra request per auction. */
function extractDocs(html: string): ChannelDoc[] {
  const $ = load(html)
  const docs: ChannelDoc[] = []
  $('a[href]').each((_i, el) => {
    const href = $(el).attr('href')
    if (!href || !/\.pdf(?:$|\?)/i.test(href)) return
    docs.push({ url: absoluteUrl(href), label: clean($(el).text()) || 'Sheriff Sale Terms' })
  })
  return docs
}

async function fetchChannel(slug: string): Promise<ChannelResult | null> {
  try {
    const html = await htmlFetch(`${US_BASE}/${slug}`)
    const docs = extractDocs(html)
    if (html.includes('id="customCalendar"')) {
      return { rows: (await fetchCalendarPages(slug)).flatMap(extractGridRows), docs }
    }
    if (!html.includes('"data":{"Data":[') && hasNoPublicListings(html)) return { rows: [], docs }
    return { rows: extractGridRows(html), docs }
  } catch (err) {
    console.error(`[us-bid4assets] failed to fetch channel "${slug}"`, err)
    return null
  }
}

/** Every sampled listing title follows "<County/Parish name>, <ST> Sheriff
 *  Sale: <address>" (e.g. "Franklin County, PA Sheriff Sale: 761 FREY ROAD",
 *  "Calcasieu Parish, LA Sheriff Sale: 4008 WEST WALTON STREET") — more
 *  reliable than the row's own `County` field, which is sometimes null. */
const TITLE_RE = /^(.+?),\s*([A-Z]{2})\s+(?:Sheriff Sale|Foreclosure Auction):/

/** Some titles carry a leading status marker before the county name, e.g.
 *  "***STAYED***Adams County, PA Sheriff Sale: …" — that status is already
 *  captured separately via `row.IsPostponedOrStayed` (see `cancelled`), so
 *  strip it here rather than let it leak into the county name. */
function parseCountyState(title: string | null): { county: string | null; state: string | null } {
  if (!title) return { county: null, state: null }
  const m = title.match(TITLE_RE)
  return m ? { county: m[1] ?? null, state: m[2] ?? null } : { county: null, state: null }
}

/** "2026-09-11T15:00:00" -> ISO string kept as naive local time (matching how
 *  the other crawlers store court-published times without a UTC offset,
 *  since the actual zone varies by county/channel) plus a German-labelled
 *  display string, consistent with dk/is. */
function parseTermin(actualCloseTime: string | null): { auctionDateIso: string | null; auctionDateText: string | null } {
  if (!actualCloseTime) return { auctionDateIso: null, auctionDateText: null }
  const m = actualCloseTime.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return { auctionDateIso: null, auctionDateText: null }
  const [, y, mo, d, hh, mm] = m
  return { auctionDateIso: `${y}-${mo}-${d}T${hh}:${mm}:00`, auctionDateText: `${d}.${mo}.${y}, ${hh}:${mm} Uhr` }
}

function extractPhotoUrls(images: unknown[] | null | undefined): string[] {
  if (!Array.isArray(images)) return []
  return images
    .map((img) => {
      if (typeof img === 'string') return img
      if (img && typeof img === 'object') {
        const obj = img as Record<string, unknown>
        const url = obj.Url ?? obj.url ?? obj.ImageUrl
        return typeof url === 'string' ? url : null
      }
      return null
    })
    .filter((url): url is string => Boolean(url))
    .map(absoluteUrl)
}

export function mapRow(row: RawRow, docs: ChannelDoc[], platformId: string): Auction {
  const externalId = String(row.AuctionID)
  const title = clean(row.Asset_Title?.replace(/^\*{2,}[^*]+\*{2,}/, '') ?? '') || null
  const { county, state } = parseCountyState(title)
  const region = state ? (US_STATE_NAMES[state] ?? state) : ''
  const court = /Foreclosure Auction:/.test(title ?? '') ? 'Clerk of Court' : 'Sheriff'
  const authority = county ? `${county} ${court}` : 'Bid4Assets Sheriff Sale'
  // Clerk sales sometimes put the case caption where the address belongs.
  let address = clean(row.Address ?? '') || null
  if (address && / vs\.? /i.test(address)) address = null
  if (address && county && state && !new RegExp(`\\b${state}\\b`).test(address)) {
    address = `${address}, ${county}, ${state}`
  }
  const minimumBid =
    row.MinimumBid != null && row.MinimumBid > 1 && row.CurrentBidString !== 'Pending' ? row.MinimumBid : null
  const { auctionDateIso, auctionDateText } = parseTermin(row.ActualCloseTime)

  const formatUsd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`

  // Neither field is a property valuation — DebtAmount is the judgment/debt
  // balance and MinimumBid is the opening bid, not an appraised value. Unlike
  // DK/SE/HU/GB (where the source publishes an actual valuation), Bid4Assets
  // exposes no such field, so marketValueEur stays null rather than
  // mislabeling debt/bid as a property value; both amounts are still surfaced
  // as explicitly labeled figures in the description.
  const marketValueEur = null
  const marketValueText = null

  const description =
    [
      row.DebtAmount && row.DebtAmount > 0 ? `Debt amount: ${formatUsd(row.DebtAmount)}` : null,
      minimumBid != null ? `Minimum bid: ${formatUsd(minimumBid)}` : null,
      row.Defendant ? `Defendant: ${row.Defendant}` : null,
      row.Plaintiff ? `Plaintiff: ${row.Plaintiff}` : null,
      row.Township ? `Township: ${row.Township}` : null,
      row.Attorney ? `Attorney: ${row.Attorney}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || null

  const attachments: Attachment[] = docs.map((doc) => ({
    kind: classifyAttachment(doc.label, doc.url),
    label: doc.label,
    filename: doc.url.split('/').pop()?.split('?')[0] ?? 'terms.pdf',
    sizeBytes: null,
    fileId: doc.url,
    proxyUrl: doc.url,
  }))

  const photos = extractPhotoUrls(row.Images)
  const detailUrl = `${US_BASE}/auction/${row.AuctionID}`

  return {
    platform: platformId,
    country: COUNTRY,
    region,
    externalId,
    // Unlike FR (which never publishes a real court reference), many US
    // judicial sheriff sales do — use it when present.
    caseNumber: row.CourtCase || row.SheriffNumber || '',
    authority,
    title,
    address,
    marketValueEur,
    marketValueText,
    currency: minimumBid != null ? 'USD' : null,
    startingBid: minimumBid,
    auctionDateIso,
    auctionDateText,
    cancelled: row.IsPostponedOrStayed === true,
    sourceUpdatedIso: null,
    pdfUrl: attachments[0]?.proxyUrl ?? null,
    detailUrl,
    pdfUrlUpstream: attachments[0]?.proxyUrl ?? null,
    detailUrlUpstream: detailUrl,
    attachments,
    description,
    photoCount: photos.length,
    thumbnailUrl: photos[0] ?? null,
    ...(photos.length > 0 ? { photoUrls: photos } : {}),
  }
}

/** `complete` is false when any channel failed: its listings are missing from
 *  this run, so the crawl must not be recorded as a success or they would
 *  read as gone (see crawl-state.ts recordCrawlScope). */
export async function fetchAllListings(
  platformId: string,
): Promise<{ auctions: Auction[]; total: number | null; complete: boolean }> {
  const results: (ChannelResult | null)[] = new Array(US_CHANNELS.length).fill(null)

  let cursor = 0
  async function worker() {
    while (cursor < US_CHANNELS.length) {
      const i = cursor++
      await sleep(REQUEST_DELAY_MS)
      results[i] = await fetchChannel(US_CHANNELS[i]!)
    }
  }
  await Promise.all(Array.from({ length: CHANNEL_CONCURRENCY }, worker))

  const failed = results.filter((r) => r === null).length
  if (failed === US_CHANNELS.length) throw new Error(`bid4assets.com: all ${failed} channels failed`)
  if (failed > 0) console.warn(`[us-bid4assets] ${failed}/${US_CHANNELS.length} channels failed — crawl incomplete`)

  const seen = new Set<string>()
  const auctions: Auction[] = []
  for (const result of results) {
    if (!result) continue
    for (const row of result.rows) {
      const externalId = String(row.AuctionID)
      if (seen.has(externalId)) continue
      seen.add(externalId)
      auctions.push(mapRow(row, result.docs, platformId))
    }
  }

  return { auctions, total: auctions.length, complete: failed === 0 }
}
