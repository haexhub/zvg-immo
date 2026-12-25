import { parseAreaValue } from '~/server/utils/extract/sizes'

// Huutokaupat publishes no size fields; sellers write sizes into the title and
// text in Finnish real-estate shorthand ("3h+k (72 m²)", "kiinteistö (0,37 ha)").

const DWELLING_CATEGORIES = new Set(['Asunnot', 'Loma-asunnot ja mökit', 'Lomaosakkeet'])

const NUM = '(?:\\d{1,3}(?:[ \\u00a0]\\d{3})+|\\d+(?:[.,]\\d+)?)'
const SQM = '(?:m²|m2(?!\\d)|neliö)'
const HA = '(?:ha(?![\\p{L}])|hehtaari\\p{L}*|hektar)'
const AREA = `(${NUM}\\s*(?:${SQM}|${HA}))`
const APPROX = '(?:(?:noin|ca\\.?|n\\.|yhteensä|yht\\.)\\s*){0,2}'
/** Room code: "3h+k", "1h+kt+parvi", "4 h + k + s", "2+K+S". */
const ROOM_CODE = '(?<![\\d,.])\\d\\s*[hr]?(?:\\s*\\+\\s*(?:\\d?wc|\\p{L}+))+'

function compile(source: string): RegExp {
  return new RegExp(source, 'gimu')
}

const LIVING_PATTERNS = [
  compile(`(?:asuinpinta-ala|huoneistoala|asuinneliöt)\\D{0,30}?${AREA}`),
  compile(`${ROOM_CODE}\\s*[,(]?\\s*(?:pinta-ala:?\\s*)?(${NUM}\\s*${SQM})`),
  compile(`(${NUM}\\s*${SQM})\\s*[,(]?\\s*\\d\\s*h\\s*\\+`),
  compile(`(?:yksiö|kaksio|kolmio|neliö|huoneisto|lägenhet|-osake)\\s*[(,]?\\s*(${NUM}\\s*${SQM})`),
  compile(`(${NUM}\\s*${SQM})\\s*(?:neliömetrin\\s+)?suuruis`),
]

const LAND_PATTERNS = [
  compile(`(?:kiinteistön|tontin|tilan|määräalan|^)\\s*(?:kokonais)?pinta-ala(?:\\s+on)?:?\\s*${APPROX}${AREA}`),
  compile(`(?:fastighetens|tomtens)\\s+storlek\\s+är\\s*${APPROX}${AREA}`),
  compile(`(?:kiinteistö|tontti|omakotitalo|tila|määräala)\\p{L}*\\s*\\(\\s*${APPROX}(${NUM}\\s*${HA})`),
  compile(`(?:kiinteistö|tontti)\\p{L}*\\s*\\(\\s*(${NUM}\\s*${SQM})\\s*\\)`),
  compile(`(?:kiinteistö|tontti|tila)\\p{L}*\\s+${APPROX}(${NUM}\\s*${HA})`),
  compile(`(${NUM}\\s*${HA})(?::n)?\\s+(?:\\p{L}+-\\s*ja\\s+)?\\p{L}*(?:kiinteistö|tila(?!\\p{L}))`),
  compile(`(?:kiinteistö|tila)\\p{L}*[^().\\n]{0,40}\\(\\s*(${NUM}\\s*${HA})\\s*\\)`),
  compile(`(?:kiinteistö|tontti)\\p{L}*[^.\\n]{0,40},\\s+(${NUM}\\s*${HA})`),
  compile(`(?:yhteensä|yht\\.)\\s*${APPROX}(${NUM}\\s*${HA})`),
]
/** "Omakotitalokiinteistö 2 000 m²": below this the figure may be the house. */
const BARE_PLOT_RE = compile(`(?:kiinteistö|tontti)\\p{L}*\\s+(${NUM}\\s*${SQM})`)
const MIN_BARE_PLOT_SQM = 400
/** Housing-company shares and fractional shares come without a plot of their own. */
const SHARE_RE = /osake|osakkeet|huoneisto|määräosa|kvotdel/i

const ROOM_CODE_RE = compile('(?<![\\d,.])(\\d)\\s*(?:h(?:\\s*\\+\\s*|\\s*,\\s*keittiö)|\\+\\s*k)')
const ROOM_WORD_RE = compile('(yksiö|kaksio|kolmio)(?!\\p{L})')
const ROOM_WORD_COUNT: Record<string, number> = { yksiö: 1, kaksio: 2, kolmio: 3 }

/** The one value all matches agree on; contradicting figures yield null. */
function agreed(values: number[]): number | null {
  const unique = [...new Set(values)]
  return unique.length === 1 ? unique[0]! : null
}

function areas(text: string, patterns: RegExp[]): number[] {
  return patterns.flatMap((re) =>
    [...text.matchAll(re)].flatMap((m) => {
      const value = parseAreaValue(m[1]!.replace(/hehtaari\p{L}*|hektar/iu, 'ha').replace(/neliö/i, 'm²'))
      return value != null && value > 0 ? [Math.round(value * 100) / 100] : []
    }),
  )
}

export interface FiFacts {
  sourceLivingAreaSqm: number | null
  sourceLandAreaSqm: number | null
  sourceRooms: number | null
}

export function parseFiFacts(category: string | null | undefined, text: string): FiFacts {
  const dwelling = DWELLING_CATEGORIES.has(category ?? '')
  const codes = [...text.matchAll(ROOM_CODE_RE)].map((m) => Number(m[1]))
  const words = [...text.matchAll(ROOM_WORD_RE)].map((m) => ROOM_WORD_COUNT[m[1]!.toLowerCase()]!)
  const barePlots = areas(text, [BARE_PLOT_RE]).filter((v) => v >= MIN_BARE_PLOT_SQM)
  return {
    sourceLivingAreaSqm: dwelling ? agreed(areas(text, LIVING_PATTERNS)) : null,
    sourceLandAreaSqm: SHARE_RE.test(text) ? null : agreed([...areas(text, LAND_PATTERNS), ...barePlots]),
    sourceRooms: dwelling ? agreed(codes.length > 0 ? codes : words) : null,
  }
}
