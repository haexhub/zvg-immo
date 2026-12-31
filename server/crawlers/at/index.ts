import type { Auction, CrawlResult } from '~/types/auction'
import type { CrawlOptions, PlatformCrawler } from '../types'
import { AT_BASE, AT_REGIONS, AT_REGION_NAMES, COUNTRY } from './constants'
import { buildSearchUrl, fetchListHtml, parseListingHtml } from './list'
import { enrichInBatches, fetchDetail, type DetailInfo } from './detail'
import { fetchResult } from './result'

const PLATFORM_ID = 'at-edikte'

/** 18 months forward — covers every announced auction comfortably while
 *  staying well under the portal's `SearchMax=4999`. */
const RANGE_MONTHS_FORWARD = 18

type AuctionDetailFields = Pick<
  Auction,
  | 'caseNumber'
  | 'authority'
  | 'address'
  | 'marketValueEur'
  | 'marketValueText'
  | 'startingBid'
  | 'description'
  | 'attachments'
  | 'pdfUrl'
  | 'pdfUrlUpstream'
  | 'photoCount'
  | 'thumbnailUrl'
  | 'sourceLivingAreaSqm'
  | 'sourceLandAreaSqm'
>

function applyDetail(auction: AuctionDetailFields, info: DetailInfo): void {
  if (info.caseNumber) auction.caseNumber = info.caseNumber
  if (info.authority) auction.authority = info.authority
  if (info.address) auction.address = info.address
  if (info.schaetzwertEur != null) auction.marketValueEur = info.schaetzwertEur
  if (info.schaetzwertText) auction.marketValueText = info.schaetzwertText
  if (info.ausrufpreisEur != null) auction.startingBid = info.ausrufpreisEur
  if (info.sourceLivingAreaSqm != null) auction.sourceLivingAreaSqm = info.sourceLivingAreaSqm
  if (info.sourceLandAreaSqm != null) auction.sourceLandAreaSqm = info.sourceLandAreaSqm
  if (info.description) auction.description = info.description
  if (info.attachments.length > 0) auction.attachments = info.attachments
  if (info.pdfUrl) {
    auction.pdfUrl = info.pdfUrl
    auction.pdfUrlUpstream = info.pdfUrlUpstream
  }
  auction.photoCount = info.photoCount
  if (info.thumbnailUrl) auction.thumbnailUrl = info.thumbnailUrl
}

async function enrichOne(auction: Auction): Promise<void> {
  const r = await enrichInBatches([auction], applyDetail)
  // Throw on failure so the enrich task leaves the listing unstamped and
  // retries it on a later run instead of dropping it from the queue.
  if (r.errors > 0) throw new Error('at-edikte detail fetch failed', { cause: r.firstError })
}

/** A postponed "Meistbotsverteilung" shows in the list as a plain
 *  "Verschiebung", so only the detail page tells it from an auction. A failed
 *  fetch keeps the row. */
async function dropPostponedDistributions(auctions: Auction[]): Promise<Auction[]> {
  const kept: Auction[] = []
  for (const auction of auctions) {
    const postponed = auction.auctionDateText?.startsWith('Verschiebung') && auction.detailUrlUpstream
    const info = postponed ? await fetchDetail(auction.detailUrlUpstream!).catch(() => null) : null
    if (!info?.isDistribution) kept.push(auction)
  }
  return kept
}

async function crawl(opts: CrawlOptions): Promise<CrawlResult> {
  const regionCode = opts.region.toLowerCase()
  const regionName = AT_REGION_NAMES[regionCode]
  if (!regionName) {
    throw new Error(`AT crawler does not support region ${opts.region}`)
  }
  const enrichDetails = opts.enrichDetails ?? true

  const now = new Date()
  const dateFrom = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const dateTo = new Date(now.getFullYear(), now.getMonth() + RANGE_MONTHS_FORWARD, now.getDate())

  const url = buildSearchUrl(regionCode, dateFrom, dateTo)
  const html = await fetchListHtml(url)
  const listed = parseListingHtml(html, regionCode, PLATFORM_ID)
  const auctions = await dropPostponedDistributions(listed.auctions)
  const totalReported = listed.totalReported == null
    ? null
    : listed.totalReported - (listed.auctions.length - auctions.length)

  if (enrichDetails && auctions.length > 0) {
    const result = await enrichInBatches(auctions, applyDetail)
    if (result.errors > 0) {
      console.warn(
        `[at-edikte] ${regionCode}: enriched ${result.enriched}/${auctions.length}, ${result.errors} detail fetches failed`,
      )
    }
  }

  return {
    platform: PLATFORM_ID,
    platformsSucceeded: [PLATFORM_ID],
    source: AT_BASE,
    countries: [COUNTRY],
    regions: [regionName],
    fetchedAt: new Date().toISOString(),
    totalReported,
    auctions,
  }
}

export const atEdikteCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Ediktsdatei (Justiz Österreich)',
  baseUrl: AT_BASE,
  country: COUNTRY,
  regions: AT_REGIONS,
  crawl,
  enrichOne,
  fetchResult,
}
