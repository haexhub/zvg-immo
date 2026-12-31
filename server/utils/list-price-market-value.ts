// Platforms whose listing only publishes the starting price ("Начална цена",
// "alghind", "lähtöhinta", "Auktionslimit", "prezzo base", "mise à prix").
// Their market value can only come from the appraisal, i.e. from the LLM
// extraction — never from the listing (issue #572).

import type { Auction, AuctionExtraction } from '~/types/auction'

const LIST_PRICE_ONLY_PLATFORMS = new Set([
  'agi',
  'bg-bcpea',
  'bg-zapori',
  'dga-ag',
  'ee-oksjonikeskus',
  'fi-huutokaupat',
  'fr-avoventes',
  'fr-licitor',
  'gr-eauction24',
  'lt-eaukcionai',
  'sk-notar',
])
const BGN_PER_EUR = 1.95583

/** Start-price platforms that sell in a local currency too. The appraisal is in
 *  the listing's currency and may equal the opening price, which in Romania is
 *  the appraised value at a first auction. */
const LOCAL_CURRENCY_PLATFORMS = new Set(['ro-repes'])

/** True for a stored number that is just the starting price. A real appraisal
 *  never equals it: Bulgarian sales open below the appraised value. */
function isStartingPrice(value: number | null | undefined, startingBid: number | null | undefined): boolean {
  return value != null && startingBid != null && Math.abs(value - startingBid) < 1
}

/** "461 €" for a starting price of 460.8: the text the old crawlers wrote. */
function isListPriceText(text: string | null | undefined, startingBid: number): boolean {
  return !!text && text.replace(/\D/g, '') === String(Math.round(startingBid))
}

/** True when `value` is one of the amounts written in a leva-only text, or their
 *  sum (several parcels without a stated total). A value that is neither has been
 *  converted already (by the model, or by an earlier apply whose result was
 *  stored next to the unchanged text). */
function isLevaAmount(value: number, text: string): boolean {
  if (!/лв|лев|BGN/i.test(text) || /€|EUR|евро/i.test(text)) return false
  const amounts = (text.match(/\d(?:[\d\s.,]*\d)?/g) ?? []).map((raw) => {
    const [, whole, cents = '0'] = raw.replace(/\s/g, '').match(/^(.*?)(?:[.,](\d{1,2}))?$/)!
    return Number(`${whole!.replace(/[.,]/g, '')}.${cents}`)
  })
  const sum = amounts.reduce((total, amount) => total + amount, 0)
  return [...amounts, sum].some((amount) => Math.abs(amount - value) < 1)
}

/** True when the quoted amount is clearly in another currency than the offer:
 *  read as the offer's, it would be off about fivefold. */
function namesOtherCurrency(text: string | null, currency: string | null | undefined): boolean {
  const lei = /\b(?:RON|lei)\b/i.test(text ?? '')
  const euro = /€|\bEUR|\beuro/i.test(text ?? '')
  return lei !== euro && currency != null && currency !== (lei ? 'RON' : 'EUR')
}

/** Removes a starting price that older rows stored as market value. Mutates
 *  the auction and extraction freshly read from the database, and hands the
 *  stored appraisal value back to the extraction so a later write without an
 *  LLM pass does not lose it. */
/** True while such an appraisal still lacks its euro amount. */
export function awaitsEurConversion(auction: Auction): boolean {
  return LOCAL_CURRENCY_PLATFORMS.has(auction.platform) && auction.marketValue != null && auction.marketValueEur == null
}

export function sanitizeStoredMarketValue(auction: Auction, extraction: AuctionExtraction | null): void {
  if (LOCAL_CURRENCY_PLATFORMS.has(auction.platform)) {
    // The next write without a model pass needs the amount in the offer's currency.
    if (extraction?.llmAnalyzedAt) extraction.marketValueEur = auction.marketValue
    return
  }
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
  if (LOCAL_CURRENCY_PLATFORMS.has(auction.platform)) {
    // Despite its name, the extraction states the amount in the listing's currency.
    let value = extraction.marketValueEur
    if (value === undefined) return true
    const text = extraction.marketValueText ?? null
    if (namesOtherCurrency(text, auction.currency)) value = null
    const unchanged = auction.marketValue === value
    auction.marketValue = value
    auction.marketValueEur = auction.currency === 'EUR' ? value : unchanged ? auction.marketValueEur : null
    auction.marketValueText = text
    return true
  }
  if (!LIST_PRICE_ONLY_PLATFORMS.has(auction.platform)) return false
  if (extraction.marketValueEur === undefined) return true
  let value = extraction.marketValueEur
  const text = extraction.marketValueText ?? null
  // Appraisals from before the euro changeover state leva.
  if (value != null && text && isLevaAmount(value, text)) {
    value = Math.round((value / BGN_PER_EUR) * 100) / 100
  }
  if (isStartingPrice(value, auction.startingBid)) value = null
  auction.marketValueEur = value
  auction.marketValue = value
  auction.currency = value != null ? 'EUR' : null
  auction.marketValueText = text
  return true
}
