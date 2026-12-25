/** Key facts from the official sale notice, the only place the portal states them. */

export interface LvFacts {
  kind: 'Dzīvoklis' | 'Dzīvojamā māja' | 'Zemes gabals' | 'Zemes gabals ar ēkām' | 'Būve' | null
  livingAreaSqm: number | null
  landAreaSqm: number | null
  rooms: number | null
}

const NUMBER = String.raw`(\d{1,3}(?: \d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`
// The portal often loses the superscript of "m²", leaving a bare "m".
const UNIT = String.raw`\s*(ha|kv\.?\s?m|kvm|m2|m²|m)(?![\p{L}\d])`
const AREA = NUMBER + UNIT
const AFTER_LABEL = new RegExp(String.raw`platīb\p{L}*(?:\s+ir)?\s*[-–—:]?\s*` + AREA, 'iu')
const BEFORE_LABEL = new RegExp(AREA + String.raw`\s*(?:kopēj\p{L}+\s+)?platīb`, 'iu')

/** A small fraction ("1/2 domājamā daļa") sells part of a property; shares of
 *  common property carry long denominators ("601/11876"). */
const SHARE = /(?:[½¼⅓¾⅔]|(?<![\d/])\d{1,2}\/\d{1,2}(?![\d/]))\s*(?:\([^)]*\)\s*)?(?:domājam|dom\.\s?d)/iu
const SEVERAL_UNITS = /(?<!\p{L})(?:divus|trīs|četrus|piecus|sešus|\d+)\s+(?:dzīvokļu īpašum|atsevišķ\p{L}+ īpašum)/iu

const ROOMS: [RegExp, number][] = [
  [/(?<!\p{L})(?:vienistabas|vienas istabas)/iu, 1],
  [/(?<!\p{L})(?:divistabu|divu istabu)/iu, 2],
  [/(?<!\p{L})(?:trīsistabu|trīs istabu)/iu, 3],
  [/(?<!\p{L})(?:četristabu|četru istabu)/iu, 4],
  [/(?<!\p{L})(?:piecistabu|piecu istabu)/iu, 5],
]

const APARTMENT = /(?<!\p{L})dzīvok(?:lis|li|ļa|ļu īpašum)(?!\p{L})/iu
const HOUSE_AREA = new RegExp(
  String.raw`dzīvojam\p{L}+ (?:māj\p{L}+|ēk\p{L}+)(?:\s*\([^)]*\)|\s+ar kadastra apzīmējumu [\d ]+)?,?\s*(?:ar\s+)?kopēj\p{L}+ platīb\p{L}*\s*[-–—:]?\s*` + AREA,
  'iu',
)
/** What the property consists of, as far as it starts with land. */
const LAND_FIRST = /(?:sastāv\p{L}*|sastāvs)\s*[-–—:]?\s*(?:no\s+)?(?:(?:vienas|viena|divām|diviem|divas|neapbūvēt\p{L}+|apbūvēt\p{L}+)\s+)*(?:zemes (?:vienīb|gabal)|zemesgabal)/iu
const PARCEL = /(?=zemes (?:vienīb|gabal)|zemesgabal)/iu
const END_OF_COMPOSITION = /Izsoles|Piedzinēj|Īpašnie|Kreditor|sākumcena|novērtējum|Īpašuma tiesības|Atbilstoši|lietošanas mērķ/iu

function toSqm(value: string, unit: string): number {
  const n = Number(value.replace(/ /g, '').replace(',', '.'))
  return Math.round((unit.toLowerCase() === 'ha' ? n * 10_000 : n) * 100) / 100
}

function areaIn(text: string): number | null {
  const after = AFTER_LABEL.exec(text)
  const before = BEFORE_LABEL.exec(text)
  const m = after && (!before || after.index <= before.index) ? after : before
  return m ? toSqm(m[1]!, m[2]!) : null
}

function apartmentArea(text: string): number | null {
  const start = text.search(APARTMENT)
  if (start < 0) return null
  const window = text.slice(start, start + 260).split(/zemes|zemesgabal|domājam/iu)[0]!
  return areaIn(window)
}

/** The sentences saying what the property consists of. */
function compositionOf(text: string): string {
  const start = text.search(/sastāv/iu)
  return start < 0 ? '' : text.slice(start).replace(/\([^)]*\)/g, '').split(END_OF_COMPOSITION)[0]!
}

function landArea(composition: string): number | null {
  const areas = composition.split(PARCEL).map((part) => {
    // Forest stands and buildings have areas of their own.
    const parcel = part.split(/t\.\s?sk|no tiem|tajā skaitā|mežaudz|būv|māj|ēk[au]/iu)[0]!
    const direct = new RegExp(String.raw`^\S+ \S+ ${AREA}`, 'iu').exec(parcel)
    return areaIn(parcel) ?? (direct ? toSqm(direct[1]!, direct[2]!) : null)
  })
  const known = areas.filter((a): a is number => a != null)
  return known.length ? Math.round(known.reduce((sum, a) => sum + a, 0) * 100) / 100 : null
}

export function parseLvNotice(notice: string | null): LvFacts {
  const text = (notice ?? '').replace(/\s+/g, ' ')
  const facts: LvFacts = { kind: null, livingAreaSqm: null, landAreaSqm: null, rooms: null }
  if (!text || SEVERAL_UNITS.test(text)) return facts
  const whole = !SHARE.test(text)

  const composition = compositionOf(text)
  const namesHouse = /dzīvojam\p{L}+ (?:māj|ēk)\p{L}*(?! apbūv)/iu.test(composition)

  if (LAND_FIRST.test(text)) {
    const house = HOUSE_AREA.exec(text)
    facts.kind = namesHouse ? 'Dzīvojamā māja' : /būv|ēk[aāu]/iu.test(composition) ? 'Zemes gabals ar ēkām' : 'Zemes gabals'
    if (whole) {
      facts.landAreaSqm = landArea(composition)
      if (house) facts.livingAreaSqm = toSqm(house[1]!, house[2]!)
    }
  } else if (APARTMENT.test(text)) {
    facts.kind = 'Dzīvoklis'
    if (whole) {
      facts.livingAreaSqm = apartmentArea(text)
      const digit = /(?<![\d/])([1-9])[- ]ista[bp]/iu.exec(text)?.[1]
      facts.rooms = ROOMS.find(([re]) => re.test(text))?.[1] ?? (digit ? Number(digit) : null)
    }
  } else if (namesHouse) {
    facts.kind = 'Dzīvojamā māja'
    const house = HOUSE_AREA.exec(text)
    if (whole && house) facts.livingAreaSqm = toSqm(house[1]!, house[2]!)
  } else if (/sastāv\p{L}*\s+no\s+\p{L}*\s*būv/iu.test(text)) {
    facts.kind = 'Būve'
  }
  return facts
}
