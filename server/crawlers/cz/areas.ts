// Areas and layout from Czech auction descriptions. The API has no such fields,
// so a value is only returned when the text names it unambiguously.

const NUM = String.raw`(\d{1,3}(?:[ \u00a0.]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)`
const SQM = String.raw`m\s?[2²](?![\p{L}\d])`

// "podlahové ploše 31,86 m2", "Užitná plocha jednotky je 77,63 m2"
const LIVING_RE = new RegExp(
  String.raw`(?:podlahov|užitn|obytn)\p{L}+\s+(?:ploch|ploš|výmě[rř])\p{L}+([^\d;]{0,50}?)${NUM}\s*${SQM}`,
  'giu',
)
// "Celková výmě[rř]a pozemků je 411 m²"
const LAND_TOTAL_RE = new RegExp(
  String.raw`celkov\p{L}+\s+(?:výmě[rř]|ploch)\p{L}+\s+(?:všech\s+)?pozemk\p{L}+[^\d;]{0,40}?${NUM}\s*${SQM}`,
  'giu',
)
// "parc.č. 4144/1 zahrada o výměře 1983 m2": one parcel with its area.
const PARCEL_RE = new RegExp(
  String.raw`(?:parc(?:ela|elní)?\.?\s*(?:č(?:íslo|\.)?\s*)?|p\.\s?(?:p\.\s?)?č\.\s*)(st\.?\s*)?(\d+(?:\/\d+)?)` +
    String.raw`((?:(?!parc|p\.\s?č)[^;]){0,90}?)výmě[rř]\p{L}+\s+${NUM}\s*${SQM}`,
  'giu',
)
// Any stated area: one not tied to a parcel number would be missing from the sum.
const STATED_AREA_RE = new RegExp(String.raw`výmě[rř]\p{L}+\s+${NUM}\s*${SQM}`, 'giu')
const SHARE = /pod[ií]l(?!\p{L}*\s+na\s+společn)|spoluvlastn/iu
const FLAT = /bytov\p{L}+\s+jednot|\bbyt(?:u|ě)?\s+č\./iu
const OTHER_PARCEL = /není\s+předmětem/iu

function toNumber(raw: string): number {
  return Number(raw.replace(/[ \u00a0.]/g, '').replace(',', '.'))
}

function single(values: number[]): number | null {
  const distinct = [...new Set(values.filter((v) => v > 0))]
  return distinct.length === 1 ? distinct[0]! : null
}

export function parseLivingAreaSqm(text: string): number | null {
  const values = [...text.matchAll(LIVING_RE)]
    .filter((m) => !/balk|lodži|sklep|teras|zastav|pozem/iu.test(m[1]!))
    .map((m) => toNumber(m[2]!))
  return single(values)
}

/** Plot size: the stated total, else the sum of the listed parcels. Flats and
 *  shares carry none, as the parcels are not the offered object's alone. */
export function parseLandAreaSqm(text: string, isFlat = false): number | null {
  if (isFlat || FLAT.test(text) || SHARE.test(text)) return null
  const total = single([...text.matchAll(LAND_TOTAL_RE)].map((m) => toNumber(m[1]!)))
  if (total != null) return total
  if (OTHER_PARCEL.test(text)) return null
  const parcels = new Map<string, number>()
  const listed = [...text.matchAll(PARCEL_RE)]
  if (listed.length !== [...text.matchAll(STATED_AREA_RE)].length) return null
  for (const m of listed) {
    parcels.set(`${m[1] ? 'st ' : ''}${m[2]}`, toNumber(m[4]!))
  }
  const sum = [...parcels.values()].reduce((a, b) => a + b, 0)
  return sum > 0 ? sum : null
}

/** Rooms from the layout code: "3+kk" and "3+1" are three rooms plus kitchen. */
export function parseRooms(text: string): number | null {
  const layouts = [...text.matchAll(/(?<![\d/+,.])([1-9])\s?\+\s?(?:kk|1)(?![\p{L}\d])/giu)]
  return single(layouts.map((m) => Number(m[1])))
}
