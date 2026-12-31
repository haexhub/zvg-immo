import type { Auction } from '~/types/auction'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { COUNTRY, MAP_URL, PAGE_SIZE, REGION_NAME, UA } from './constants'

const SQM_PER_ACRE = 4046.86
const CANCELLED_RE = /^TAX SALE CANCELLED[^-]*-\s*/i

export interface Pin {
  title: string
  url: string
  muni: string
  lat: number | null
  lng: number | null
  tender: number | null
  /** "$10,700.00", or bullets on members-only listings. */
  assessed: string | null
  /** Closing day as midnight UTC, in seconds. */
  closes_ts: number | null
  /** "<municipality> <sale date> <file number>". */
  muni_ref: string | null
  image: string | null
  image_count: number | null
  locked: number
}

export async function htmlFetch(url: string, accept = 'text/html'): Promise<string> {
  const res = await fetch(url, {
    headers: { Accept: accept, 'Accept-Language': 'en-CA,en;q=0.9', 'User-Agent': UA },
    signal: AbortSignal.timeout(30_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`ontariotaxsales.ca ${url}: HTTP ${res.status}`)
  return res.text()
}

/** "$10,700.00" → 10700; masked or missing values → null. */
export function parseCadAmount(text: string | null | undefined): number | null {
  const n = Number(text?.match(/\$\s*([\d,]+(?:\.\d+)?)/)?.[1]?.replace(/,/g, ''))
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

/** "7.84AC 200.00FR", "Vacant Approx 1.5 Acres" → m². */
export function parseAcres(text: string | null | undefined): number | null {
  const acres = Number(text?.match(/(\d*\.?\d+)\s*ac(?:res?)?\b/i)?.[1])
  return Number.isFinite(acres) && acres > 0 ? Math.round(acres * SQM_PER_ACRE) : null
}

export function mapPin(pin: Pin, platformId: string): Auction {
  const externalId = pin.url.match(/\/property\/([a-z0-9-]+)\/?$/i)?.[1] ?? pin.url
  const title = pin.title.replace(CANCELLED_RE, '').trim()
  const date = pin.closes_ts ? new Date(pin.closes_ts * 1000).toISOString().slice(0, 10) : null
  const tender = pin.tender != null && pin.tender > 0 ? Math.round(pin.tender) : null
  const assessed = parseCadAmount(pin.assessed)
  // Members-only listings only carry a blurred teaser, which is not a photo.
  const image = !pin.locked && pin.image && !pin.image.includes('/ots-blur/') ? pin.image : null
  // Titles note the size in brackets: "Point Rd (Vacant Approx 1.5 Acres), …".
  const land = parseAcres(title.match(/\(([^)]*)\)/)?.[1])

  return {
    platform: platformId,
    country: COUNTRY,
    region: REGION_NAME,
    externalId,
    caseNumber: externalId.match(/-\d{4}-\d{2}-\d{2}-(.+)$/)?.[1] ?? '',
    // Municipal tax sales have no court; the municipality sells.
    authority: pin.muni,
    title,
    address: title.replace(/\s*\([^)]*\)/g, ''),
    marketValueEur: null,
    marketValue: assessed,
    currency: assessed != null || tender != null ? 'CAD' : null,
    marketValueText: assessed != null ? `${assessed.toLocaleString('de-DE')} CAD (Assessed Value)` : null,
    startingBid: tender,
    auctionDateIso: date,
    auctionDateText: date ? date.split('-').reverse().join('.') : null,
    cancelled: CANCELLED_RE.test(pin.title),
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl: pin.url,
    pdfUrlUpstream: null,
    detailUrlUpstream: pin.url,
    attachments: [],
    description: tender != null ? `Mindestgebot: ${tender.toLocaleString('de-DE')} CAD` : null,
    photoCount: image ? (pin.image_count ?? 1) : 0,
    thumbnailUrl: image,
    ...(pin.lat != null && pin.lng != null ? { lat: pin.lat, lng: pin.lng } : {}),
    ...(land != null ? { sourceLandAreaSqm: land } : {}),
  }
}

export async function fetchAllListings(
  platformId: string,
): Promise<{ auctions: Auction[]; total: number; complete: boolean }> {
  const pins: Pin[] = []
  let total = 0
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const body = await htmlFetch(`${MAP_URL}?upcoming=1&limit=${PAGE_SIZE}&offset=${offset}`, 'application/json')
    const page = JSON.parse(body) as { pins?: Pin[]; total?: number; has_more?: boolean }
    if (!Array.isArray(page.pins)) throw new Error('ontariotaxsales.ca: map data has no pins — API changed?')
    pins.push(...page.pins)
    total = page.total ?? pins.length
    if (!page.has_more || page.pins.length === 0) break
  }
  // Ontario always has upcoming tax sales; reporting an empty success would
  // hide every stored listing instead of letting it go stale.
  if (pins.length === 0) throw new Error('ontariotaxsales.ca: no upcoming sales — API changed?')
  return { auctions: pins.map((p) => mapPin(p, platformId)), total, complete: pins.length >= total }
}
