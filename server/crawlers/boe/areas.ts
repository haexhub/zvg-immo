import type { Auction } from '~/types/auction'
import { parseLocaleNumber } from '~/server/utils/extract/sizes'

type Areas = Pick<Auction, 'sourceLandAreaSqm' | 'sourceLivingAreaSqm'>

const AREA = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(?:m2|m²|m\.2|metros?\s+cuadrados)`
// Parts of a property that carry their own surface figure.
const ANNEX = /garaje|trastero|terraza|jard[ií]n|porche|patio|s[oó]tano|anejo|parcela|solar/i

const numbers = (text: string, re: RegExp): Array<{ index: number; value: number }> =>
  [...text.matchAll(re)].flatMap((m) => {
    const value = parseLocaleNumber(m[1] ?? '')
    return value != null && value > 0 ? [{ index: m.index, value }] : []
  })

/** A figure only counts when the description states exactly one of its kind. */
function single(values: number[]): number | null {
  const distinct = [...new Set(values)]
  return distinct.length === 1 ? distinct[0]! : null
}

function dwellingFigures(text: string, qualifier: string): number[] {
  const after = String.raw`superficie\s+(?:total\s+)?${qualifier}[^.;\d]{0,40}?${AREA}`
  const before = String.raw`${AREA}\s+(?:de\s+superficie\s+)?${qualifier}`
  return [after, before]
    .flatMap((source) => numbers(text, new RegExp(source, 'gi')))
    .filter((f) => !ANNEX.test(text.slice(Math.max(0, f.index - 40), f.index)))
    .map((f) => f.value)
}

// "Ocupa una superficie de N m2" / "Mide: N m2" name a flat's own size; in a
// house description the same words usually mean the plot.
function flatFigures(text: string): number[] {
  if (/parcela|solar|unifamiliar|chalet|adosad|paread/i.test(text)) return []
  const lead = String.raw`(?:ocupa\s+una\s+(?:superficie|extensi[oó]n\s+superficial)(?:\s+aproximada)?\s+de|\bmide\s*:?)`
  return numbers(text, new RegExp(String.raw`${lead}\s*${AREA}`, 'gi')).map((f) => f.value)
}

/** Reads sizes from the registry prose of one lot, gated by its asset type. */
export function parseAreas(description: string | null, assetType: string | null): Areas {
  if (!description || !assetType) return {}
  if (/vivienda/i.test(assetType)) {
    const useful = dwellingFigures(description, '[uú]til')
    const built = useful.length ? useful : dwellingFigures(description, '(?:total\\s+)?construida')
    const living = single(built.length ? built : flatFigures(description))
    return living != null ? { sourceLivingAreaSqm: living } : {}
  }
  // A share of a parcel is not the buyer's land.
  if (!/solar|r[uú]stica|suelo|terreno/i.test(assetType) || /indivis|cuota\s+de\s+\d/i.test(description)) {
    return {}
  }
  const re = new RegExp(String.raw`(?:superficie|extensi[oó]n|cabida)[^.;\d]{0,40}?${AREA}`, 'gi')
  const land = single(numbers(description, re).map((f) => f.value))
  return land != null ? { sourceLandAreaSqm: land } : {}
}
