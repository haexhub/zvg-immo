import { parseAreaValue } from '~/server/utils/extract/sizes'

// Oksjonikeskus has no size fields; the notice states them in Estonian legal
// wording ("korter üldpinnaga 66,1 m2", "kinnisasja pindala 5277 m2").

const NUM = '(?:\\d{1,3}(?:[ \\u00a0]\\d{3})+|\\d+)(?:,\\d+)?'
const SQM = `(${NUM}\\s*(?:m²|m2(?!\\d)))`
const AREA = `(${NUM}\\s*(?:m²|m2(?!\\d)|ha(?!\\p{L})))`

function compile(source: string): RegExp {
  return new RegExp(source, 'giu')
}

const FLAT_LIVING = [
  compile(`(?:üldpind(?:\\s+on)?|üldpinnaga(?:\\s+on)?|üldpindalaga|hooneosa pind:|eluruumi suurus on)\\s*${SQM}`),
  compile(`(?:korter|korteriomand)\\p{L}*[^.\\n]{0,60}?pindalaga\\s*${SQM}`),
  compile(`toaline[^.\\n(]{0,80}\\(\\s*${SQM}`),
]
const HOUSE_LIVING = [
  compile(`eluruumi suurus on\\s*${SQM}`),
  compile(`(?:elamu|eluhoone|eramu)[^.\\n]{0,120}?suletud netopin(?:d|naga)\\s*(?:on\\s+)?${SQM}`),
]
const TOTAL_LAND = compile(`(?:kogupindala(?:\\s+on)?|kogupind(?:\\s+on)?)\\s*:?\\s*${AREA}`)
const LAND = [
  TOTAL_LAND,
  // "pindala" but not of a building ("ehitusalune pindala", "netopindala").
  compile(`(?<!alune\\s|neto|üld|köetav\\s)(?:pindala(?:ga)?|suurusega)\\s*:?\\s*${AREA}`),
  compile(`(?:elamumaa|maatulundusmaa|ärimaa|tootmismaa)(?:\\s+100\\s?%)?,\\s*${AREA}`),
]

const FLAT_RE = /korter|eluruum/i
const HOUSE_RE = /elamu(?!maa)|eluhoone|eramu|talu|suvila/i
/** Fractions of a property: the figures describe the whole, not the share. */
const SHARE_TITLE_RE = /kaasomand|mõtteli(?:ne|se) osa/i
const SHARE_TEXT_RE = /(?<!\d)\d{1,2}\/\d{1,2}\s*(?:suurune\s+)?(?:kaasomand|mõtteli)/i

const ROOM_WORDS: Record<string, number> = { ühe: 1, kahe: 2, kolme: 3, nelja: 4, viie: 5 }
const ROOMS = compile('(?:(?<![\\d,./-])(\\d{1,2})[\\s-]*|(?<!\\p{L})(ühe|kahe|kolme|nelja|viie))toali(?:ne|se)|tubade arv:\\s*(\\d{1,2})')

/** The one value all matches agree on; contradicting figures yield null. */
function agreed(values: number[]): number | null {
  const unique = [...new Set(values)]
  return unique.length === 1 ? unique[0]! : null
}

function areas(text: string, patterns: RegExp[]): number[] {
  return patterns.flatMap((re) =>
    [...text.matchAll(re)].flatMap((m) => {
      const value = parseAreaValue(m[1]!)
      return value != null && value > 0 ? [Math.round(value * 100) / 100] : []
    }),
  )
}

export interface EeFacts {
  sourceLivingAreaSqm: number | null
  sourceLandAreaSqm: number | null
  sourceRooms: number | null
}

export function parseEeFacts(title: string, announcement: string | null): EeFacts {
  const text = [title, announcement].filter(Boolean).join('\n')
  if (SHARE_TITLE_RE.test(title) || SHARE_TEXT_RE.test(text)) {
    return { sourceLivingAreaSqm: null, sourceLandAreaSqm: null, sourceRooms: null }
  }
  const flat = FLAT_RE.test(title) || /korteriomand/i.test(text)
  const dwelling = flat || HOUSE_RE.test(text)
  const rooms = [...text.matchAll(ROOMS)].map((m) => Number(m[1] ?? m[3] ?? ROOM_WORDS[m[2]!.toLowerCase()]))
  const total = agreed(areas(text, [TOTAL_LAND]))
  return {
    sourceLivingAreaSqm: dwelling ? agreed(areas(text, flat ? FLAT_LIVING : HOUSE_LIVING)) : null,
    // A flat's plot belongs to the whole apartment association.
    sourceLandAreaSqm: flat ? null : (total ?? agreed(areas(text, LAND))),
    sourceRooms: dwelling ? agreed(rooms) : null,
  }
}
