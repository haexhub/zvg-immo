// What the scanned notices state, read from their OCR text. Every auctioneer
// lays them out differently, so a fact is only taken from an unambiguous phrase.
import type { FetchedResult } from '~/types/auction-result'

const WORD = String.raw`(?!(?:Obec|Okres|Okresný|Katastrálne|Katastrálny)(?!\p{L}))\p{Lu}\p{L}*`
/** "Vranov nad Topľou", "Bratislava — Staré Mesto". */
/** A name continues on the next line only after a word that cannot end it
 *  (an adjective or a preposition); otherwise that line starts something else. */
const GAP = String.raw`(?:[^\S\n]+|(?<=[áéý])\s+)`
const NAME = String.raw`${WORD}(?:(?:[^\S\n]*[-–—]\s*|${GAP}(?:(?:nad|pod|pri|na)\s+)?)${WORD})*`
const MUNICIPALITY_FIRST = new RegExp(String.raw`[Oo]bec\s*:?\s+(?<municipality>${NAME})\s*,\s*[Oo]kres\s*:?\s+(?<district>${NAME})`, 'u')
const DISTRICT_FIRST = new RegExp(String.raw`[Oo]krese?\s*:?\s+(?<district>${NAME})\s*,\s*[Oo]bec\s*:?\s+(?<municipality>${NAME})`, 'u')

/** Thousands may be parted by several spaces in a scan. */
const AMOUNT = String.raw`(\d{1,3}(?:(?: {1,3}|[.,])\d{3})+|\d+)(?:[.,](\d{2}|-))?\s*(?:,-)?\s*(?:€|EUR|Eur)`
const LOWEST_BID = new RegExp(String.raw`[Nn]ajni[žŽzZ][šŠsS]ie podanie\s*:?[^\p{L}\d]{0,4}${AMOUNT}`, 'u')
/** Only punctuation or "… vo výške" may stand before the amount: anything else
 *  is a sentence about thresholds or a number the scan broke apart. */
const BEFORE_PRICE = String.raw`(?:[^\p{L}\d\n]*|(?:(?!vyššia|presiah|presah)[^\n])*?vo výške[^\p{L}\d\n]*)`
const PRICE = new RegExp(String.raw`[Cc]en[ay] dosiahnut[áa] vydra[žz]en[íi]m${BEFORE_PRICE}${AMOUNT}`, 'gu')
/** Alone on its line: inside a sentence or before ": bolo" it says nothing. */
const NO_BID = /^\W*nebolo urobené ani najni[žz][šs]ie podanie\W*$/im

const amount = (whole: string, cents = '') => Number(`${whole.replace(/\D/g, '')}.${/^\d+$/.test(cents) ? cents : '0'}`)

/** "VEĽKÉ KAPUŠANY" → "Veľké Kapušany". */
function titleCase(raw: string): string {
  const name = raw.replace(/\s+/g, ' ')
  if (name !== name.toUpperCase() || name.length <= 3) return name
  return name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase())
}

export function parseSkAnnouncement(text: string) {
  const place = (MUNICIPALITY_FIRST.exec(text) ?? DISTRICT_FIRST.exec(text))?.groups
  const bid = LOWEST_BID.exec(text)
  return {
    municipality: place ? titleCase(place.municipality!) : null,
    district: place ? titleCase(place.district!) : null,
    startingBid: bid ? amount(bid[1]!, bid[2]) : null,
  }
}

export function parseSkResult(text: string): FetchedResult {
  const prices = new Set([...text.matchAll(PRICE)].map((m) => amount(m[1]!, m[2])).filter((n) => n > 0))
  const noBid = NO_BID.test(text)
  const final = { state: 'final', currency: 'EUR', rental: false } as const
  // The highest bid wins at the fall of the hammer but still has to be paid.
  if (prices.size === 1 && !noBid) return { ...final, outcome: 'awarded', price: [...prices][0]! }
  if (prices.size === 0 && noBid) return { ...final, outcome: 'no_bid', price: null }
  return { state: 'pending' }
}
