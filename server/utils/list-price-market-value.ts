// Platforms whose listing only publishes the starting price ("Начална цена").
// Their market value can only come from the appraisal, i.e. from the LLM
// extraction — never from the listing (issue #572).

import type { Auction, AuctionExtraction } from '~/types/auction'

const LIST_PRICE_ONLY_PLATFORMS = new Set(['bg-bcpea', 'bg-zapori'])
const BGN_PER_EUR = 1.95583

/** True for a stored number that is just the starting price. A real appraisal
 *  never equals it: Bulgarian sales open below the appraised value. */
function isStartingPrice(value: number | null | undefined, startingBid: number | null | undefined): boolean {
  return value != null && startingBid != null && Math.abs(value - startingBid) < 1
}

/** "461 €" for a starting price of 460.8: the text the old crawlers wrote. */
function isListPriceText(text: string | null | undefined, startingBid: number): boolean {
  return !!text && text.replace(/\D/g, '') === String(Math.round(startingBid))
}

/** Removes a starting price that older rows stored as market value. Mutates
 *  the auction and extraction freshly read from the database, and hands the
 *  stored appraisal value back to the extraction so a later write without an
 *  LLM pass does not lose it. */
export function sanitizeStoredMarketValue(auction: Auction, extraction: AuctionExtraction | null): void {
  if (!LIST_PRICE_ONLY_PLATFORMS.has(auction.platform)) return
  const startingBid = auction.startingBid
  if (isStartingPrice(auction.marketValueEur, startingBid)) {
    auction.marketValueEur = null
    auction.marketValue = null
    auction.currency = null
    if (isListPriceText(auction.marketValueText, startingBid!)) {
      auction.marketValueText = null
      if (extraction?.marketValueText !== undefined) extraction.marketValueText = null
    }
  }
  if (extraction?.llmAnalyzedAt) extraction.marketValueEur = auction.marketValueEur
}

/** Makes the appraisal value of an extraction the auction's market value,
 *  including "none". Returns false for platforms that publish their own. */
export function applyAppraisalValue(auction: Auction, extraction: AuctionExtraction): boolean {
  if (!LIST_PRICE_ONLY_PLATFORMS.has(auction.platform)) return false
  if (extraction.marketValueEur === undefined) return true
  let value = extraction.marketValueEur
  const text = extraction.marketValueText ?? null
  // Appraisals from before the euro changeover state leva.
  if (value != null && text && /лв|BGN/i.test(text) && !/€|EUR|евро/i.test(text)) {
    value = Math.round((value / BGN_PER_EUR) * 100) / 100
  }
  if (isStartingPrice(value, auction.startingBid)) value = null
  auction.marketValueEur = value
  auction.marketValue = value
  auction.currency = value != null ? 'EUR' : null
  auction.marketValueText = text
  return true
}
