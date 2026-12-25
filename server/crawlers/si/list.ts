import type { Auction } from '~/types/auction'
import { SI_API_BASE, SI_BASE, LIST_PATH, COUNTRY, UA, REAL_ESTATE_SALE_SUBJECT, PAGE_SIZE, LAND_PROPERTY_KINDS, LIVING_PROPERTY_KINDS } from './constants'
import { clean, parseSiDateTime, parseSiPrice, formatSiPrice, parseSiRooms, parseSiCoord } from './text'

interface SiAddress {
  street: string | null
  houseNumber: string | null
  zip: string | null
  city: string | null
  latitude: string | null
  longitude: string | null
}

export interface SiPublication {
  id: string
  caseNumber: number | null
  caseYear: number | null
  registerTypeRelation: { valueContent: string } | null
  courtRelation: { valueContent: string } | null
  saleStartAt: string | null
  saleEndAt: string | null
  status: string
  description: string | null
  propertyKindRelation: { valueCode: string; valueContent: string } | null
  area: string | null
  roomsRelation: { valueContent: string } | null
  floorRelation: { valueContent: string } | null
  constructionYear: number | null
  energyCertificateRelation: { valueContent: string } | null
  securityPrice: string | number | null
  cadastralMunicipalityName: string | null
  startingPrice: string | number | null
  estimatedPrice: string | number | null
  address: SiAddress | null
  pictureFileId: string | null
  pictureFileIdRelation: { urlQuery: string } | null
}

interface SiListResponse {
  list: SiPublication[]
  pagination: { offset: number; limit: number; countAll: number }
}

const MAX_PAGES = 30

function buildAddress(p: SiPublication): string | null {
  const a = p.address
  if (a && (a.street || a.city || a.zip)) {
    const line = [a.street, a.houseNumber].filter(Boolean).join(' ')
    const cityLine = [a.zip, a.city].filter(Boolean).join(' ')
    return clean(`${line}, ${cityLine}, Slowenien`)
  }
  if (p.cadastralMunicipalityName) return `${p.cadastralMunicipalityName}, Slowenien`
  return null
}

function buildCaseNumber(p: SiPublication): string {
  const kind = p.registerTypeRelation?.valueContent
  if (!p.caseNumber || !p.caseYear) return ''
  return clean(`${kind ?? ''} ${p.caseNumber}/${p.caseYear}`) ?? ''
}

function buildTitle(p: SiPublication): string | null {
  const kind = p.propertyKindRelation?.valueContent
  if (!kind) return null
  return p.area ? `${kind}, ${p.area} m²` : kind
}

function buildDescription(p: SiPublication): string | null {
  const kaution = formatSiPrice(parseSiPrice(p.securityPrice))
  const extras = [
    p.floorRelation?.valueContent ? `Etage: ${p.floorRelation.valueContent}` : null,
    p.constructionYear ? `Baujahr: ${p.constructionYear}` : null,
    p.energyCertificateRelation?.valueContent
      ? `Energieausweis: ${p.energyCertificateRelation.valueContent}`
      : null,
    kaution ? `Kaution: ${kaution}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return [clean(p.description), extras || null].filter(Boolean).join('\n') || null
}

export function mapPublication(p: SiPublication, platformId: string): Auction {
  // A sale that has not opened yet has a start but no end.
  const { iso: auctionDateIso, label: auctionDateText } = parseSiDateTime(p.saleEndAt ?? p.saleStartAt)
  const price = parseSiPrice(p.estimatedPrice)
  const detailUrl = `${SI_BASE}/single/${p.id}`
  const thumbnailUrl =
    p.pictureFileId && p.pictureFileIdRelation
      ? `${SI_API_BASE}/public/download${p.pictureFileIdRelation.urlQuery}`
      : null

  const kindCode = p.propertyKindRelation?.valueCode ?? ''
  const areaSqm = parseSiPrice(p.area)

  return {
    platform: platformId,
    country: COUNTRY,
    region: '',
    externalId: p.id,
    caseNumber: buildCaseNumber(p),
    authority: p.courtRelation?.valueContent ?? '',
    title: buildTitle(p),
    address: buildAddress(p),
    marketValueEur: price,
    marketValueText: formatSiPrice(price),
    startingBid: parseSiPrice(p.startingPrice),
    sourceSecurityDeposit: parseSiPrice(p.securityPrice),
    auctionDateIso,
    auctionDateText,
    cancelled: p.status === 'canceled',
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl,
    pdfUrlUpstream: null,
    detailUrlUpstream: detailUrl,
    attachments: [],
    description: buildDescription(p),
    photoCount: thumbnailUrl ? 1 : 0,
    thumbnailUrl,
    sourceLivingAreaSqm: LIVING_PROPERTY_KINDS.includes(kindCode) ? areaSqm : null,
    sourceLandAreaSqm: LAND_PROPERTY_KINDS.includes(kindCode) ? areaSqm : null,
    sourceRooms: parseSiRooms(p.roomsRelation?.valueContent),
    lat: parseSiCoord(p.address?.latitude),
    lng: parseSiCoord(p.address?.longitude),
  }
}

export async function fetchAllListings(
  platformId: string,
): Promise<{ auctions: Auction[]; total: number | null; complete: boolean }> {
  const auctions: Auction[] = []
  let offset = 0
  let countAll: number | null = null
  // Stays false when MAX_PAGES cuts the walk short before countAll.
  let complete = false

  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(`${SI_API_BASE}${LIST_PATH}`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        filter: { saleSubject: [REAL_ESTATE_SALE_SUBJECT] },
        pagination: { offset, limit: PAGE_SIZE },
      }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`sodnedrazbe.si list fetch failed: ${res.status}`)

    const data = (await res.json()) as Partial<SiListResponse> | null
    const pageCountAll = data?.pagination?.countAll
    if (!Array.isArray(data?.list) || typeof pageCountAll !== 'number' || !Number.isInteger(pageCountAll)) {
      throw new Error('sodnedrazbe.si list: unexpected response shape (list/pagination.countAll)')
    }
    for (const p of data.list) auctions.push(mapPublication(p, platformId))
    countAll = pageCountAll

    offset += PAGE_SIZE
    if (offset >= countAll) {
      complete = true
      break
    }
  }

  if (!complete) {
    // Hitting the page cap leaves publications unfetched: keep what we have,
    // but the crawl must not count as complete or the rest would read as gone.
    console.warn(`[si-sodnedrazbe] hit MAX_PAGES (${MAX_PAGES}) with ${(countAll ?? 0) - auctions.length} publications unfetched`)
  }
  return { auctions, total: countAll, complete }
}
