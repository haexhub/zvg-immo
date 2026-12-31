import type { AuctionOutcome } from '~/types/auction-result'

/** Where the amount is a rent the outcomes with an amount say so. */
export function resultLabelKey(outcome: AuctionOutcome, rental: boolean): string {
  const suffix = rental && (outcome === 'awarded' || outcome === 'bid_not_sold') ? 'Rental' : ''
  return `objektDetail.result.${outcome}${suffix}`
}

/** What may still change about a provisional result. */
export function provisionalNoteKey(outcome: AuctionOutcome): string {
  return `objektDetail.result.${outcome === 'no_bid_hearing' ? 'provisionalOffers' : 'provisionalBid'}`
}

// Crawlers drop the cents of starting prices: below this, one euro is more
// than a percent.
const MIN_COMPARABLE_START = 100

/** How far the price went beyond the starting bid, in percent. Null where the
 *  two do not compare (rent, or a price including VAT or extra charges) and
 *  where the figure would be no more than rounding. */
export function surchargePercent(price: number | null, startingBid: number | null | undefined, rental: boolean, inclExtras = false): number | null {
  if (rental || inclExtras || !price || !startingBid || startingBid < MIN_COMPARABLE_START) return null
  // The dropped cents move a starting price by up to half a unit.
  if (Math.abs(price - startingBid) <= 0.5) return null
  const percent = (price / startingBid - 1) * 100
  return Math.round(percent) === 0 ? null : percent
}
