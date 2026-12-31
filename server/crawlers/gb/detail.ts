import { load } from 'cheerio'
import type { Auction } from '~/types/auction'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import type { DocumentIdentity } from '~/server/utils/raw-archive'
import { GB_BASE, GB_ONLINE_BASE, UA, ONLINE_CRAWL_DELAY_MS, isRobotsDisallowed } from './constants'
import { parseGbAreas } from './areas'

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function absoluteUrl(href: string): string {
  return href.startsWith('http') ? href : `${GB_BASE}${href.startsWith('/') ? '' : '/'}${href}`
}

/** online.auctionhouse.co.uk's robots.txt declares `Crawl-delay: 5`. enrichOne
 *  is called with concurrency by the enrich task (server/tasks/enrich.ts), so
 *  a per-call delay alone wouldn't actually space out requests when several
 *  GB lots are being enriched at once — this serialises every fetch to this
 *  host through one queue with a 5s minimum gap, regardless of how many
 *  callers are in flight. */
let onlineQueue: Promise<unknown> = Promise.resolve()
let lastOnlineFetchAt = 0

export async function onlineFetch(url: string): Promise<Response> {
  const run = onlineQueue.then(async () => {
    const wait = lastOnlineFetchAt + ONLINE_CRAWL_DELAY_MS - Date.now()
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    lastOnlineFetchAt = Date.now()
    return fetch(url, {
      headers: { Accept: 'text/html', 'Accept-Language': 'en-GB,en;q=0.9', 'User-Agent': UA },
      signal: AbortSignal.timeout(20_000),
    })
  })
  // Keep the queue alive even if this fetch fails, so later callers aren't
  // stuck behind a rejected promise forever.
  onlineQueue = run.catch(() => undefined)
  return run
}

interface DetailInfo {
  /** "Semi-Detached House" from the lot summary box. */
  propertyType: string | null
  bedrooms: number | null
  auctionDateIso: string | null
  auctionDateText: string | null
  description: string | null
  photoUrls: string[]
  lat: number | null
  lng: number | null
}

/** Own-site lot pages (www.auctionhouse.co.uk/<region>/auction/lot/<id>) —
 *  traditional room/livestream auctions, batched under one date+time. No
 *  coordinates: the map embed here is only a postcode search, not a
 *  lat/lng pin (unlike the online-auction template below). */
export function parseOwnDetail(html: string): DetailInfo {
  const $ = load(html)

  const dateText = clean($('.auction-info-header:contains("Auction Date")').first().next('p').text())
  const timeText = clean($('.auction-info-header:contains("Auction Time")').first().next('p').text())
  const dm = dateText.match(/(\d{2})\/(\d{2})\/(\d{4})/)
  const tm = timeText.match(/^(\d{2}):(\d{2})/)
  const auctionDateIso = dm ? `${dm[3]}-${dm[2]}-${dm[1]}T${tm ? `${tm[1]}:${tm[2]}` : '00:00'}:00` : null
  const auctionDateText = [dateText, timeText].filter(Boolean).join(' ') || null

  // .preline's direct <p> children alternate a bold "label" paragraph
  // (Tenure, Location, Accommodation, Exterior, Services, ...) and the free
  // text under it. The "Important Notice to Prospective Buyers"/"Additional
  // Fees" boilerplate further down lives in a nested wrapper div, so this
  // direct-child selector naturally stops before it and keeps just the
  // actual property description.
  const sections: string[] = []
  $('.preline > p').each((_i, el) => {
    const $p = $(el)
    const text = clean($p.text())
    if (!text) return
    if ($p.hasClass('auction-info-header') || sections.length === 0) sections.push(text)
    else sections[sections.length - 1] += `\n${text}`
  })
  const description = sections.join('\n\n') || null

  const photoUrls = [
    ...new Set(
      // The floor plan sits above the gallery in the page; keep it last.
      [...$('.carousel-inner img').toArray(), ...$('img[alt="Floorplan"]').toArray()]
        .map((el) => $(el).attr('src'))
        .filter((src): src is string => Boolean(src))
        .map((src) => absoluteUrl(src).replace(/(\/lot-image\/\d+)(?:\?w=\d+)?$/, '$1?w=1200'))
        .filter((src) => !isRobotsDisallowed(src)),
    ),
  ]

  const summary = parseSummary($, '.guideprice + ul')
  return { ...summary, auctionDateIso, auctionDateText, description, photoUrls, lat: null, lng: null }
}

/** Summary bullets beside the guide price: type first, then "3 Bedrooms". */
function parseSummary($: ReturnType<typeof load>, list: string): Pick<DetailInfo, 'propertyType' | 'bedrooms'> {
  const items = $(list).first().children('li').map((_i, li) => clean($(li).text())).get()
  const bedrooms = items.map((t) => t.match(/^(\d+) Bedrooms?$/i)?.[1]).find(Boolean)
  const first = items[0]
  return {
    propertyType: first && !/bedroom|tenure|auction|exchange|completion/i.test(first) ? first : null,
    bedrooms: bedrooms ? Number(bedrooms) : null,
  }
}

const STOP_HEADINGS = /^(important notice|administration charge|note\b|additional fees|disbursements)/i

/** online.auctionhouse.co.uk/lot/details/<guid> — the online-bidding
 *  template. Unlike the own-site template, its Google Maps embed carries the
 *  actual lat/lng (`.../maps/embed/v1/place?q=<lat>,<lng>`), and there's no
 *  single scheduled date+time — only a bidding open time and a closing date
 *  (only the date, no time, is published outside the JS-rendered countdown),
 *  taken from the page's own meta description. */
export function parseOnlineDetail(html: string): DetailInfo {
  const $ = load(html)

  const metaDescription = $('meta[name="description"]').attr('content') ?? ''
  const closingDate = metaDescription.match(/closing on (\d{2})\/(\d{2})\/(\d{4})/)
  const auctionDateIso = closingDate ? `${closingDate[3]}-${closingDate[2]}-${closingDate[1]}` : null
  const opensText = clean($('.lot-highlights li:contains("Bidding Opens")').first().text())
  const auctionDateText = [opensText, closingDate ? `Closes ${closingDate[0].replace('closing on ', '')}` : null]
    .filter(Boolean)
    .join(' · ') || null

  // Each field section is an <h4>label</h4> followed by one or more <p>
  // (the markup nests a stray <p><p>...</p></p> — cheerio auto-closes the
  // outer one, leaving an empty <p></p> before the real text, so pick the
  // first non-empty one). Stops at the first boilerplate/fees heading.
  const sections: string[] = []
  const h4s = $('h4').toArray()
  for (const h4 of h4s) {
    const $h4 = $(h4)
    const label = clean($h4.text())
    if (!label) continue
    if (STOP_HEADINGS.test(label)) break
    const paragraphs: string[] = []
    for (const p of $h4.nextUntil('h4', 'p').toArray()) {
      const paragraph = clean($(p).text())
      // Every lot repeats the auctioneer's terms after this marker.
      if (/^important information/i.test(paragraph)) break
      if (paragraph) paragraphs.push(paragraph)
    }
    const text = paragraphs.join('\n')
    sections.push(text ? `${label}\n${text}` : label)
  }
  const description = sections.join('\n\n') || null

  const photoUrls = [
    ...new Set(
      $('#carousel-lot-images .carousel-inner img')
        // Later slides are lazy-loaded: `src` is a placeholder until scrolled to.
        .map((_i, el) => $(el).attr('data-src') ?? $(el).attr('src'))
        .get()
        .filter((src): src is string =>
          Boolean(src) && !src!.startsWith('data:') && !isRobotsDisallowed(src!, GB_ONLINE_BASE))
        // Without the size suffix the CDN serves the original upload.
        .map((src) => src.replace(/_web_(?:small|medium)(?=\?|$)/, '')),
    ),
  ]

  const latLng = html.match(/maps\/embed\/v1\/place\?q=(-?[\d.]+),(-?[\d.]+)/)
  const lat = latLng ? Number(latLng[1]) : NaN
  const lng = latLng ? Number(latLng[2]) : NaN

  return {
    ...parseSummary($, '.auction-open ~ ul'),
    auctionDateIso,
    auctionDateText,
    description,
    photoUrls,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  }
}

export async function enrichOne(auction: Auction): Promise<void> {
  const href = auction.detailUrlUpstream
  if (!href || isRobotsDisallowed(href)) return
  const url = new URL(href)
  const identity: DocumentIdentity = {
    platform: auction.platform,
    country: auction.country,
    region: auction.region,
    externalId: auction.externalId,
    caseNumber: auction.caseNumber,
    authority: auction.authority,
  }
  const capturedAt = new Date().toISOString()

  let detail: DetailInfo
  if (url.origin === new URL(GB_ONLINE_BASE).origin) {
    // "Legal pack" links on this template (both /lot/legals/<id> here and
    // legaldocuments.eigroup.co.uk linked from the own-site template) 302 to
    // an account login for every lot sampled during development — the PDF
    // itself is never actually reachable without an account, so it's never
    // added as an attachment (would just be a login page behind our proxy).
    // This HTML is the only G1 archive target for online lots as a result.
    const res = await onlineFetch(href)
    if (!res.ok) throw new Error(`online.auctionhouse.co.uk detail: HTTP ${res.status}`)
    const html = await res.text()
    await archiveDetailCapture(Buffer.from(html, 'utf8'), identity, href, capturedAt)
    detail = parseOnlineDetail(html)
  } else if (url.origin === new URL(GB_BASE).origin) {
    const res = await fetch(href, {
      headers: { Accept: 'text/html', 'Accept-Language': 'en-GB,en;q=0.9', 'User-Agent': UA },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`auctionhouse.co.uk detail: HTTP ${res.status}`)
    const html = await res.text()
    await archiveDetailCapture(Buffer.from(html, 'utf8'), identity, href, capturedAt)
    detail = parseOwnDetail(html)
  } else {
    // A handful of branches host their online lots on their own
    // eigonlineauctions.com subdomain instead of online.auctionhouse.co.uk
    // (e.g. ahlondon-uk.eigonlineauctions.com) — same template, but a
    // domain outside the two this crawler's robots.txt research covered.
    // Left un-enriched rather than guessing at that domain's crawl policy;
    // the list-card fields (address, guide price, type, thumbnail) still
    // populate the auction.
    return
  }

  if (detail.auctionDateIso) {
    auction.auctionDateIso = detail.auctionDateIso
    auction.auctionDateText = detail.auctionDateText
  }
  if (detail.description) auction.description = detail.description
  if (detail.propertyType && (!auction.title || auction.title === 'Property For Sale')) {
    auction.title = [detail.bedrooms ? `${detail.bedrooms} Bed` : null, detail.propertyType]
      .filter(Boolean)
      .join(' ')
  }
  const areas = parseGbAreas(detail.description ?? '', detail.propertyType ?? auction.title)
  if (areas.living != null) auction.sourceLivingAreaSqm = areas.living
  if (areas.land != null) auction.sourceLandAreaSqm = areas.land
  if (detail.photoUrls.length > 0) {
    auction.photoUrls = detail.photoUrls
    auction.photoCount = detail.photoUrls.length
    auction.thumbnailUrl ??= detail.photoUrls[0] ?? null
  }
  if (detail.lat != null && detail.lng != null) {
    auction.lat = detail.lat
    auction.lng = detail.lng
  }
}
