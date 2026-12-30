export type AuctionOutcome = 'sold' | 'awarded' | 'bid_not_sold' | 'no_bid' | 'cancelled' | 'unknown'

export type FetchedResult =
  | { state: 'pending' }
  | { state: 'final'; outcome: Exclude<AuctionOutcome, 'unknown'>; price: number | null; currency: string }

export interface AuctionResult {
  outcome: AuctionOutcome
  price: number | null
  currency: string | null
  checkedAt: string
}
