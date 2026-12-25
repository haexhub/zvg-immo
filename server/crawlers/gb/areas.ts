/** Areas stated in lot prose. The text rules don't read "sq ft"/"sq m"/acres,
 *  so only clearly attributed figures are taken; anything ambiguous stays empty. */

const NUM = String.raw`(\d[\d,]*(?:\.\d+)?)`
const UNIT = String.raw`(sq\.? ?ft\b|square feet|sq\.? ?m\b|sqm\b|square met(?:re|er)s|m2\b|m²|acres?\b|hectares?\b)`
const GAP = String.raw`[^.\d]{0,45}?`

const RESIDENTIAL = /house|flat|apartment|bungalow|maisonette|cottage/i
const LAND = /\bland\b|\bplot\b|\bsite\b/i

const LIVING_RES = [
  new RegExp(String.raw`(?:total (?:approximate )?floor area|gross internal (?:floor )?area)${GAP}${NUM}\s*${UNIT}`, 'gi'),
  new RegExp(String.raw`\b(?:accommodation|property|flat|apartment|house|bungalow|it) extends to${GAP}${NUM}\s*${UNIT}`, 'gi'),
  new RegExp(String.raw`${NUM}\s*${UNIT}\.? of (?:living|accommodation)\b`, 'gi'),
]

const LAND_RES = [
  new RegExp(String.raw`\b(?:plot|site|land|landholding|paddock|woodland|grounds)\b${GAP}(?:extending|extends|measuring|measures)${GAP}${NUM}\s*${UNIT}`, 'gi'),
  new RegExp(String.raw`${NUM}[ -]*(acres?|hectares?)[ -](?:plot|site)\b`, 'gi'),
  new RegExp(String.raw`${NUM} (acres?|hectares?) of (?:land|grounds|woodland|paddocks?)\b`, 'gi'),
]
/** On a lot that is land itself, "extending to 2 acres" needs no subject. */
const BARE_LAND_RE = new RegExp(String.raw`(?:extending|extends) to${GAP}${NUM}\s*(acres?\b|hectares?\b)`, 'gi')

function toSqm(value: string, unit: string): number {
  const n = Number(value.replace(/,/g, ''))
  const u = unit.toLowerCase()
  if (u.startsWith('acre')) return Math.round(n * 4046.86)
  if (u.startsWith('hectare')) return Math.round(n * 10_000)
  if (/f(?:ee)?t$/.test(u)) return Math.round(n * 0.092903)
  return Math.round(n)
}

/** The one value the patterns agree on, or null when they name several. */
function single(text: string, patterns: RegExp[], max: number): number | null {
  const found = new Set<number>()
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const sqm = toSqm(m[1]!, m[2]!)
      if (sqm > 0 && sqm <= max) found.add(sqm)
    }
  }
  return found.size === 1 ? [...found][0]! : null
}

export function parseGbAreas(
  text: string,
  propertyType: string | null,
): { living: number | null; land: number | null } {
  const flat = text.replace(/\s+/g, ' ')
  const type = propertyType ?? ''
  const landPatterns = LAND.test(type) ? [...LAND_RES, BARE_LAND_RE] : LAND_RES
  return {
    living: RESIDENTIAL.test(type) ? single(flat, LIVING_RES, 2_000) : null,
    land: single(flat, landPatterns, 100_000_000),
  }
}
