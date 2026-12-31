import type { Auction } from '~/types/auction'
import { toAuctionWallClock } from '~/lib/auction-time'
import { ANNOUNCEMENT, CALLED_OFF, COUNTRY, noticeUrl, PLATFORM_ID, SK_BASE, SK_REGIONS } from './constants'
import { fetchSk } from './fetch'
import { parseSkNotice, type SkNotice } from './notice'
import { parseSkSearch, type SkRow } from './search'

const MAX_PAGES = 30

async function search(from: string): Promise<SkRow[]> {
  const rows = new Map<string, SkRow>()
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${SK_BASE}/?auctionDateFrom=${from}&auction-search=1${page ? `&start=${page}` : ''}`
    const before = rows.size
    for (const row of parseSkSearch(await fetchSk(url))) rows.set(row.id, row)
    if (rows.size === before) return [...rows.values()]
  }
  throw new Error(`notar.sk: more than ${MAX_PAGES} result pages`)
}

function toAuction(id: string, notice: SkNotice): Auction {
  return {
    platform: PLATFORM_ID,
    country: COUNTRY,
    region: SK_REGIONS[0]!.name,
    externalId: id,
    title: 'Nehnuteľnosť',
    caseNumber: notice.number,
    authority: '',
    address: null,
    description: null,
    marketValueText: null,
    marketValue: null,
    marketValueEur: null,
    currency: null,
    auctionDateText: notice.opensAt,
    auctionDateIso: notice.opensAt,
    cancelled: false,
    sourceUpdatedIso: null,
    detailUrl: noticeUrl(id),
    detailUrlUpstream: noticeUrl(id),
    pdfUrl: notice.documents[0]?.url ?? null,
    pdfUrlUpstream: notice.documents[0]?.url ?? null,
    attachments: notice.documents.map(({ url, filename }) => ({
      kind: 'announcement', label: filename, filename, sizeBytes: null, fileId: url, proxyUrl: url,
    })),
    photoCount: 0,
    thumbnailUrl: null,
  }
}

/** A published notice keeps its facts, and every page costs one of the few
 *  requests the register allows. */
const noticeCache = new Map<string, SkNotice>()

/** Announced property auctions from today on. The subject kind is only on each
 *  announcement's own page; a call-off names the announcement it ends. */
export async function fetchAllListings(now = new Date(), known = noticeCache): Promise<Auction[]> {
  const rows = await search(toAuctionWallClock(now.toISOString(), COUNTRY)!.slice(0, 10))
  const read = async (id: string) => {
    const notice = known.get(id) ?? parseSkNotice(await fetchSk(noticeUrl(id)))
    known.set(id, notice)
    return notice
  }
  const calledOff = new Set<string>()
  for (const row of rows.filter((r) => CALLED_OFF.test(r.type))) {
    for (const id of (await read(row.id)).related) calledOff.add(id)
  }
  const auctions: Auction[] = []
  for (const row of rows.filter((r) => ANNOUNCEMENT.test(r.type) && !calledOff.has(r.id))) {
    const notice = await read(row.id)
    if (notice.subject.startsWith('Nehnute')) auctions.push(toAuction(row.id, notice))
  }
  return auctions
}
