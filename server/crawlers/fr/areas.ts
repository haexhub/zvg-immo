import { parseLocaleNumber } from '~/server/utils/extract/sizes'

/** Sizes stated in French sale-notice prose, shared by the French crawlers. */

const AREA = String.raw`(\d{1,3}(?:[ .]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(?:m²|m2(?!\d))`
const DWELLING = 'appartement|maison|studio|pavillon|villa'
// "73a 25ca", "00 hectare 13 ares 13 centiares": the cadastral way to state a
// parcel's size.
const CADASTRAL =
  /(?<![\d,.])(?:(\d+)\s*(?:ha|hectares?)\s*)?(\d{1,2})\s*(?:a|ares?)(?:\s+et)?\s*(\d{1,2})\s*(?:ca|centiares?)\b/gi
const SHARE = /indivis|quote[- ]part|quotit[ée]/i
const ROOM_WORDS = [
  'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze',
  'treize', 'quatorze', 'quinze',
]

export function isDwellingTitle(title: string | null): boolean {
  return new RegExp(`\\b(?:${DWELLING})\\b`, 'i').test(title ?? '')
}

function values(text: string, pattern: string): number[] {
  return [...text.matchAll(new RegExp(pattern, 'gi'))].flatMap((m) => {
    const n = parseLocaleNumber(m[1] ?? '')
    return n != null && n > 0 ? [n] : []
  })
}

/** A figure only counts when the text states exactly one of its kind. */
function single(found: number[]): number | null {
  const distinct = [...new Set(found)]
  return distinct.length === 1 ? distinct[0]! : null
}

export function parseFrLivingArea(text: string): number | null {
  const habitable = [
    ...values(text, String.raw`(?:habitable|carrez)(?:\s+(?:de|est\s+de|:))?\s*${AREA}`),
    ...values(text, String.raw`${AREA}\s*(?:habitables?|(?:en\s+)?loi\s+carrez)`),
  ]
  if (habitable.length > 0) return single(habitable)
  return single([
    ...values(text, String.raw`^\s*(?:d['’]une\s+(?:surface|superficie)\s+)?de\s+${AREA}`),
    ...values(
      text,
      String.raw`\b(?:${DWELLING})\s+(?:d['’]une\s+(?:surface|superficie)\s+)?de\s+${AREA}`,
    ),
  ])
}

/** Plot size; only meaningful for houses and bare land, never for a flat. */
export function parseFrLandArea(text: string): number | null {
  if (SHARE.test(text)) return null
  const cadastral = [...text.matchAll(CADASTRAL)].map(
    (m) => Number(m[1] ?? 0) * 10_000 + Number(m[2]) * 100 + Number(m[3]),
  )
  const metric = values(
    text,
    String.raw`(?:terrain|parcelle|contenance)(?:\s+(?:de|d['’]une\s+(?:surface|superficie|contenance)\s+de|pour))?\s+${AREA}`,
  )
  return single([...cadastral, ...metric].filter((n) => n > 0))
}

/** "T3"/"F3"/"type 3" and "trois pièces" count main rooms, not bedrooms. */
export function parseFrRooms(text: string): number | null {
  // Room lists after "comprenant" describe floors and cellars, not the total.
  const head = text.split(/comprenant|composée?\s+de/i)[0] ?? ''
  const type = head.match(/\bde\s+type\s+[TF]?\s?([1-9])(?![\d/])/i)
  if (type) return Number(type[1])
  const count = head.match(
    new RegExp(String.raw`\bde\s+(\d{1,2}|${ROOM_WORDS.join('|')})\s+pièces?\b`, 'i'),
  )?.[1]
  if (!count) return null
  const word = ROOM_WORDS.indexOf(count.toLowerCase())
  return word >= 0 ? word + 1 : Number(count) || null
}
