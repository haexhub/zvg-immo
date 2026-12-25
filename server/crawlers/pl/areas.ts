// Areas and room count from Polish notice texts. A value is only returned when
// the text names one unambiguous figure for the offered object.

const NUM = String.raw`(\d{1,3}(?:[ \u00a0.]\d{3})+(?:,\d+)?|\d+(?:[,.]\d+)?)`
const SQM = String.raw`m\s?2|m²|m\.?\s?kw\.?|mkw`
const POW = String.raw`(?:pow\.|pow(?=[\s,])|powierzchni\p{L}*)`

// "powierzchnię użytkową 70,80 m kw", "pow. użyt. 45 m2"
const USABLE_RE = new RegExp(
  String.raw`${POW},?\s*(?:użyt\p{L}*|mieszkaln\p{L}*)\.?([^\d;]{0,40}?)${NUM}\s*(?:${SQM})`,
  'giu',
)
// "lokal mieszkalny nr 35 o powierzchni 52,91 m²"
const FLAT_RE = new RegExp(
  String.raw`lokal\p{L}*\s+mieszkaln\p{L}*([^;]{0,70}?)\bo\s+(?:łącznej\s+)?${POW}\s*${NUM}\s*(?:${SQM})`,
  'giu',
)
// "Powierzchnia lokalu mieszkalnego wynosi: 42,02 m2"
const FLAT_IS_RE = new RegExp(
  String.raw`powierzchni\p{L}*\s+lokalu(?:\s+mieszkalnego)?\s+wynosi()\s*[:\-–]?\s*${NUM}\s*(?:${SQM})`,
  'giu',
)
// "o łącznej powierzchni 0,2127 ha", "o pow, 1325 mkw"
const AREA_RE = new RegExp(
  String.raw`${POW}[,:]?((?:[^\d;]|\d+\/\d+){0,40}?)${NUM}\s*(ha|arów|ary|ar|${SQM})(?![\p{L}\d])`,
  'giu',
)

const FLAT_OR_UNIT = /lokal\p{L}*\s+(?:mieszkaln|niemieszkaln|użytkow)|lokalow|spółdzielcz/iu
const NON_RESIDENTIAL = /niemieszkaln|garaż\p{L}*\s+(?:podziemn|wielostanowisk)|postojow|lokal\p{L}*\s+użytkow/iu
const SHARE = /udział|ułamkow/iu
const OUTBUILDING = /gospodarcz|garaż|stodoł|obor|magazyn/iu

function toNumber(raw: string): number {
  const compact = raw.replace(/[ \u00a0]/g, '')
  const grouped = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(compact)
  return Number((grouped ? compact.replace(/\./g, '') : compact).replace(',', '.'))
}

function single(values: number[]): number | null {
  const distinct = [...new Set(values.filter((v) => v > 0))]
  return distinct.length === 1 ? distinct[0]! : null
}

/** The subject of the notice is named in its first sentences. */
function lead(title: string, description: string): string {
  return `${title} ${description.slice(0, 250)}`
}

export function parseLivingAreaSqm(title: string, description = ''): number | null {
  const text = `${title}\n${description}`
  if (NON_RESIDENTIAL.test(lead(title, description))) return null
  const usable: number[] = []
  let outbuildings = false
  for (const m of text.matchAll(USABLE_RE)) {
    if (/zabudow|działk|grunt|piwnic\p{L}*\s+o/iu.test(m[1]!)) continue
    const before = text.slice(Math.max(0, m.index - 80), m.index)
    if (OUTBUILDING.test(before) && !/mieszkal/iu.test(before)) outbuildings = true
    else usable.push(toNumber(m[2]!))
  }
  // Barns beside no dwelling: what remains (a weighbridge hut, say) is no home either.
  if (outbuildings && !/mieszkal/iu.test(text)) return null
  if (usable.length) return single(usable)
  const flat = [...text.matchAll(FLAT_RE), ...text.matchAll(FLAT_IS_RE)]
    .filter((m) => !/działk|grunt|piwnic|budyn|\d\s*(?:m2|m²)/iu.test(m[1]!))
    .map((m) => toNumber(m[2]!))
  return single(flat)
}

const PARCEL_NO_RE = /działk\p{L}*[^;.\d]{0,30}?(?:nr|numer\p{L}*)\.?[^;.\d]{0,20}?(\d+(?:\/\d+)?)/giu

function landFrom(text: string): number | null {
  const all: number[] = []
  const totals: number[] = []
  for (const m of text.matchAll(AREA_RE)) {
    if (/zabudow|użytk|mieszkal|lokal|całkowit|wewnętrz|piwnic/iu.test(m[1]!)) continue
    const before = text.slice(Math.max(0, m.index - 100), m.index)
    // Parts of a plot ("w tym ... 3625 m2", "w części o pow.") are not its size.
    if (/w\s+(?:tym|części)\b[^.]{0,60}$/iu.test(before)) continue
    const unit = m[3]!.toLowerCase()
    const isSqm = unit.startsWith('m')
    // Square metres also measure buildings and rooms: they need a plot before them.
    if (isSqm) {
      const context = before + m[0]
      const plot = [...context.matchAll(/działk|grunt|nieruchomoś/giu)].at(-1)
      if (!plot || /budyn|lokal|\bdom|piwnic|garaż/iu.test(context.slice(plot.index))) continue
    }
    const factor = unit === 'ha' ? 10_000 : isSqm ? 1 : 100
    // Hectare figures are decimals ("3,2998 ha"), never grouped thousands.
    const value = Math.round((unit === 'ha' ? Number(m[2]!.replace(',', '.')) : toNumber(m[2]!)) * factor)
    all.push(value)
    if (/łączn/iu.test(m[0]) || /łączn\p{L}*\s*$/iu.test(before)) totals.push(value)
  }
  if (totals.length) return single(totals)
  // "działka nr 462 oraz innych": the one figure given is not the whole lot.
  if (/oraz\s+inn/iu.test(text)) return null
  const parcels = new Set([...text.matchAll(PARCEL_NO_RE)].map((m) => m[1]))
  return parcels.size > 1 ? null : single(all)
}

/** Plot size. Flats and shares carry none: the parcel is the whole block's, or only partly offered. */
export function parseLandAreaSqm(title: string, description = ''): number | null {
  const subject = lead(title, description)
  if (FLAT_OR_UNIT.test(subject) || SHARE.test(subject)) return null
  return landFrom(title) ?? landFrom(`${title}\n${description}`)
}

const ROOM_COUNTS: Record<string, number> = {
  jeden: 1,
  jednego: 1,
  jedno: 1,
  dwa: 2,
  dwóch: 2,
  dwu: 2,
  trzy: 3,
  trzech: 3,
  cztery: 4,
  czterech: 4,
  cztero: 4,
  pięć: 5,
  pięciu: 5,
  pięcio: 5,
}
const ROOMS_RE = new RegExp(
  String.raw`(?<![\p{L}\d/,.])(\d|${Object.keys(ROOM_COUNTS).join('|')})[\s-]*(?:pokoje|pokoi|pokojów|pokojow\p{L}+)(?!\p{L})`,
  'giu',
)

export function parseRooms(title: string, description = ''): number | null {
  if (NON_RESIDENTIAL.test(lead(title, description))) return null
  const counts = [...`${title}\n${description}`.matchAll(ROOMS_RE)].map(
    (m) => ROOM_COUNTS[m[1]!.toLowerCase()] ?? Number(m[1]),
  )
  return single(counts)
}
