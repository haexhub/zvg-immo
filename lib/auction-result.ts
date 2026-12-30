import type { AuctionOutcome } from '~/types/auction-result'

/** Where the amount is a rent the outcomes with an amount say so. */
export function resultLabelKey(outcome: AuctionOutcome, rental: boolean): string {
  const suffix = rental && (outcome === 'awarded' || outcome === 'bid_not_sold') ? 'Rental' : ''
  return `objektDetail.result.${outcome}${suffix}`
}

/** How far the price went beyond the starting bid, in percent. Null for a lease:
 *  a rent price can include taxes its starting price does not. */
export function surchargePercent(price: number | null, startingBid: number | null | undefined, rental: boolean): number | null {
  if (rental || !price || !startingBid) return null
  return (price / startingBid - 1) * 100
}
