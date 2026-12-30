import type { Auction } from '~/types/auction'
import { statesOfficialValue } from '~/lib/official-value'
import { normalizeAuctionDescription } from './description-normalization'
import { storedEurConversion } from './exchange-rate'
import { detailParserOutdated } from './tasks/detail-parser-epochs'

/** Platforms whose list only carries a generic title ("Property For Sale")
 *  that the detail page replaces. */
const DETAIL_TITLE_PLATFORMS = new Set(['ba-pravosudje', 'bg-bulgarianhouse', 'dga-ag', 'gb-auctionhouse', 'hr-fina'])

type SourceFactField = 'sourceLivingAreaSqm' | 'sourceLandAreaSqm' | 'sourceRooms'

/** Facts the list states too, but less reliably than the detail page: the
 *  detail result wins, including "none" (only a share is sold, or the area
 *  turned out to be the plot, not the floor). */
const DETAIL_FACT_FIELDS: Readonly<Record<string, readonly SourceFactField[]>> = {
  'bg-bcpea': ['sourceLivingAreaSqm', 'sourceLandAreaSqm'],
  'ca-ontariotaxsales': ['sourceLandAreaSqm'],
  'lv-eizsoles': ['sourceLivingAreaSqm', 'sourceLandAreaSqm', 'sourceRooms'],
  'si-sodnedrazbe': ['sourceLivingAreaSqm', 'sourceLandAreaSqm', 'sourceRooms'],
}

/** Detail pages are fetched once, list rows on every crawl: without this the
 *  next crawl would put the coarser list value back. */
function keepDetailFacts(next: Auction, previous: Auction): void {
  const { platform } = next
  if (previous.detailFetchedAt == null || detailParserOutdated(platform, previous.detailFetchedAt)) return
  for (const field of DETAIL_FACT_FIELDS[platform] ?? []) next[field] = previous[field] ?? null

  // The list shows the base price, the detail page the lowest admissible offer.
  if (
    platform === 'agi' &&
    previous.startingBid != null && next.startingBid != null &&
    previous.startingBid < next.startingBid &&
    previous.auctionDateIso?.slice(0, 10) === next.auctionDateIso?.slice(0, 10)
  ) next.startingBid = previous.startingBid

  // The list repeats the starting price as value; the detail page may state an appraisal.
  if (platform === 'hu-mnv' && previous.marketValue != null && previous.marketValue !== previous.startingBid) {
    next.marketValue = previous.marketValue
    next.marketValueText = previous.marketValueText
    next.currency = previous.currency
  }

  if (platform === 'si-sodnedrazbe' && previous.description != null) next.description = previous.description

  // The list only knows the documents shared by the whole sale.
  if (platform === 'us-bid4assets') {
    const listed = new Set(next.attachments.map((a) => a.proxyUrl))
    next.attachments = [...next.attachments, ...previous.attachments.filter((a) => !listed.has(a.proxyUrl))]
    next.pdfUrl = previous.pdfUrl ?? next.pdfUrl
    next.pdfUrlUpstream = previous.pdfUrlUpstream ?? next.pdfUrlUpstream
  }
}

/** Restores a date, or its time of day, that only the detail page states. A
 *  past date stays away: the source still lists the auction, so it is not over. */
function keepDetailDate(next: Auction, previous: Auction): void {
  const stored = previous.auctionDateIso
  if (previous.detailFetchedAt == null || stored == null || next.cancelled) return
  const listed = next.auctionDateIso
  const onlyTimeMissing = listed != null &&
    listed.slice(0, 10) === stored.slice(0, 10) &&
    /^(?:T00:00(?::00(?:\.000)?)?Z?)?$/.test(listed.slice(10))
  const upcoming = Date.parse(stored) >= Date.now()
  if (!onlyTimeMissing && !(listed == null && upcoming)) return
  next.auctionDateIso = stored
  next.auctionDateText = previous.auctionDateText
}

/**
 * Keeps detail-only values when a cheap list crawl returns a partial auction.
 * Mutable fields such as currentBid deliberately remain authoritative on next.
 */
export function mergeStoredAuction(next: Auction, previous: Auction): Auction {
  normalizeAuctionDescription(next)
  const normalizedPrevious = { ...previous }
  normalizeAuctionDescription(normalizedPrevious)
  const previousDescription = normalizedPrevious.description
  if (next.attachments.length === 0 && previous.attachments.length > 0) next.attachments = previous.attachments
  if (next.description == null && previousDescription != null) {
    next.description = previousDescription
  } else if (
    next.description != null &&
    previousDescription != null &&
    previous.detailFetchedAt != null &&
    previousDescription.startsWith(next.description)
  ) {
    next.description = previousDescription
  }
  if (previous.title && (
    !next.title || (previous.detailFetchedAt != null && DETAIL_TITLE_PLATFORMS.has(next.platform))
  )) next.title = previous.title
  keepDetailDate(next, previous)
  keepDetailFacts(next, previous)
  if (!next.caseNumber && previous.caseNumber) next.caseNumber = previous.caseNumber
  // Like caseNumber, some list crawls (pl, pt) leave the court empty
  // and only enrichOne fills it from the detail page.
  if (!next.authority && previous.authority) next.authority = previous.authority
  if (next.pdfUrl == null && previous.pdfUrl != null) {
    next.pdfUrl = previous.pdfUrl
    next.pdfUrlUpstream = previous.pdfUrlUpstream
  }
  if (next.detailUrl == null && previous.detailUrl != null) {
    next.detailUrl = previous.detailUrl
    next.detailUrlUpstream = previous.detailUrlUpstream
  }
  if (next.photoCount === 0 && previous.photoCount > 0) next.photoCount = previous.photoCount
  if (next.thumbnailUrl == null && previous.thumbnailUrl != null) next.thumbnailUrl = previous.thumbnailUrl
  // An official valuation the source now rejects is stated as `null`.
  const priceRejected = next.marketValue === null && statesOfficialValue(next.platform)
  if (
    !priceRejected &&
    next.marketValueEur == null &&
    next.marketValue == null &&
    (previous.marketValueEur != null || previous.marketValue != null)
  ) {
    next.marketValueEur = previous.marketValueEur
    next.marketValueText = previous.marketValueText
    next.marketValue = previous.marketValue ?? null
    next.currency = previous.currency ?? null
  } else if (next.marketValueEur == null && next.marketValue != null) {
    next.marketValueEur = storedEurConversion(next, previous)
  }
  if (next.detailFetchedAt == null && previous.detailFetchedAt != null) next.detailFetchedAt = previous.detailFetchedAt
  if (next.sourceLivingAreaSqm == null && previous.sourceLivingAreaSqm != null) next.sourceLivingAreaSqm = previous.sourceLivingAreaSqm
  if (next.sourceLandAreaSqm == null && previous.sourceLandAreaSqm != null) next.sourceLandAreaSqm = previous.sourceLandAreaSqm
  if (next.sourceRooms == null && previous.sourceRooms != null) next.sourceRooms = previous.sourceRooms
  if (next.startingBid == null && previous.startingBid != null) next.startingBid = previous.startingBid
  if (next.sourceSecurityDeposit == null && previous.sourceSecurityDeposit != null) {
    next.sourceSecurityDeposit = previous.sourceSecurityDeposit
  }
  if ((next.photoUrls == null || next.photoUrls.length === 0) && previous.photoUrls?.length) {
    next.photoUrls = previous.photoUrls
    next.photoCount = Math.max(next.photoCount, previous.photoUrls.length)
  }
  // Several list endpoints only expose a coarse address (KIP: postal code +
  // city, BOE: "CP Ort, España") that the detail page later replaces with the
  // full one. Once details were fetched the stored address wins, together
  // with its coordinates: a list-row point is often just a geocode of that
  // coarse address and would move the pin to e.g. a postal-code centroid.
  // A source that withholds the location (coordinatesWithheld) hides the
  // address too, so neither is restored for it.
  if (
    !next.coordinatesWithheld &&
    previous.detailFetchedAt != null &&
    previous.address != null &&
    next.address !== previous.address
  ) {
    next.address = previous.address
    if (previous.lat != null && previous.lng != null) {
      next.lat = previous.lat
      next.lng = previous.lng
    }
  }
  if (next.lat == null && !next.coordinatesWithheld && previous.lat != null && previous.lng != null) {
    next.lat = previous.lat
    next.lng = previous.lng
  }
  if (next.extraction == null && previous.extraction != null) next.extraction = previous.extraction
  return next
}
