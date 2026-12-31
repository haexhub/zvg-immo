import type { Auction } from '~/types/auction'
import { toAuctionWallClock } from '~/lib/auction-time'
import { COUNTRY, PLATFORM_ID, RO_BASE, RO_REGIONS } from './constants'

/** The fields read from one auction of the register's API. */
export interface RepesEntry {
  id: string
  caseId: string
  /** UTC without an offset. */
  date: string
  asset: {
    name: string | null
    type: string
    category: string
    address: { street: string | null; streetNo: string | null; city: string | null; county: string | null; gpsLocation: string | null } | null
    price: { value: number | null; currency: string } | null
    properties: { propertyType: string; value: string | null }[]
  }
}

const CATEGORIES: Record<string, string> = { APT: 'Apartament', HOU: 'Casă', LND: 'Teren', COM: 'Spațiu comercial', HOT: 'Hotel' }

/** Titles are free text and some repeat the announcement, debtor included. */
const NAMES_PEOPLE = /debitor|proprietar|\bCNP\b|\d{13}|domicili/i
const SHARE = /\bcot[aăe]\b|\d+\/\d+ din/i

const PROPERTY_LABELS: Record<string, [string, string]> = {
  LTY: ['Tip teren', ''],
  ROM: ['Număr încăperi', ''],
  USU: ['Suprafața utilă', ' m²'],
  SUR: ['Suprafața', ' m²'],
  FLO: ['Etaj', ''],
  YOC: ['An construcție', ''],
  LRN: ['Carte funciară', ''],
}

function coordinates(value: string | null | undefined): { lat: number | null; lng: number | null } {
  const [lat = 0, lng = 0] = (value ?? '').split(',').map(Number)
  // Romania only: the register holds zeros and other junk too.
  return lat > 43 && lat < 49 && lng > 20 && lng < 30 ? { lat, lng } : { lat: null, lng: null }
}

export function toAuction(entry: RepesEntry): Auction {
  const { asset, caseId, id } = entry
  const properties = new Map(asset.properties.flatMap((p) => (p.value ? [[p.propertyType, p.value.trim()] as const] : [])))
  const name = asset.name?.replace(/\s+/g, ' ').trim() ?? ''
  const share = SHARE.test(name)
  const number = (key: string) => (share ? null : Number(properties.get(key)) || null)
  const address = asset.address
  const price = asset.price?.value || null
  const url = `${RO_BASE}/listing/${caseId}/${id}`
  const publication = `${RO_BASE}/api/auctions/${caseId}/${id}/publication/`
  const filename = `publicatie-${caseId}-${id}.pdf`
  const date = toAuctionWallClock(`${entry.date}Z`, COUNTRY)

  return {
    platform: PLATFORM_ID,
    country: COUNTRY,
    region: RO_REGIONS[0]!.name,
    externalId: `${caseId}-${id}`,
    title: name && !NAMES_PEOPLE.test(name) ? name.slice(0, 200) : CATEGORIES[asset.category] ?? 'Imobil',
    caseNumber: caseId,
    authority: 'Executor judecătoresc',
    address: [
      [address?.street, address?.streetNo].filter(Boolean).join(' '),
      address?.city,
      address?.county ? `județul ${address.county}` : null,
    ].filter(Boolean).join(', ') || null,
    ...coordinates(address?.gpsLocation),
    // Built from the structured fields: the register's own text names debtors.
    description: Object.entries(PROPERTY_LABELS)
      .flatMap(([key, [label, unit]]) => (properties.has(key) ? `${label}: ${properties.get(key)}${unit}.` : []))
      .join(' ') || null,
    marketValueText: null,
    marketValue: null,
    marketValueEur: null,
    currency: price ? asset.price!.currency : null,
    startingBid: price,
    sourceRooms: number('ROM'),
    sourceLivingAreaSqm: asset.category === 'APT' ? number('USU') : null,
    sourceLandAreaSqm: asset.category === 'LND' ? number('SUR') ?? number('USU') : null,
    auctionDateText: date,
    auctionDateIso: date,
    cancelled: false,
    sourceUpdatedIso: null,
    detailUrl: url,
    detailUrlUpstream: url,
    pdfUrl: publication,
    pdfUrlUpstream: publication,
    attachments: [{ kind: 'announcement', label: 'Publicație de vânzare', filename, sizeBytes: null, fileId: publication, proxyUrl: publication }],
    photoCount: 0,
    thumbnailUrl: null,
  }
}
