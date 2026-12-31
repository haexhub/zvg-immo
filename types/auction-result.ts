export type AuctionOutcome = 'sold' | 'awarded' | 'bid_not_sold' | 'not_sold' | 'no_bid' | 'cancelled' | 'unknown'

export type FetchedResult =
  /** recheckAt: the source says when it will know more. */
  | { state: 'pending'; recheckAt?: Date }
  | { state: 'final'; outcome: Exclude<AuctionOutcome, 'unknown'>; price: number | null; currency: string; rental: boolean; inclExtras?: boolean }

export interface AuctionResult {
  outcome: AuctionOutcome
  price: number | null
  currency: string | null
  /** A lease was auctioned: price is rent, not a purchase price. */
  rental: boolean
  /** The price includes VAT or extra charges, the starting price does not. */
  inclExtras: boolean
  checkedAt: string
}
