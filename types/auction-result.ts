export type AuctionOutcome = 'sold' | 'awarded' | 'highest_bid' | 'bid_not_sold' | 'not_sold' | 'no_bid' | 'no_bid_hearing' | 'cancelled' | 'unknown'

export type FetchedResult =
  | { state: 'pending' }
  | { state: 'final'; outcome: Exclude<AuctionOutcome, 'unknown'>; price: number | null; currency: string; rental: boolean; inclExtras?: boolean
    /** Provisional: shown now, but the source says it may still change until then. */
    recheckAt?: Date }

export interface AuctionResult {
  outcome: AuctionOutcome
  price: number | null
  currency: string | null
  /** A lease was auctioned: price is rent, not a purchase price. */
  rental: boolean
  /** The price includes VAT or extra charges, the starting price does not. */
  inclExtras: boolean
  checkedAt: string
  /** May still change: a higher offer or written offers were possible at checkedAt. */
  provisional: boolean
}
