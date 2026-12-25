import { parseAreaValue } from '~/server/utils/extract/sizes'
/** "28.08.2026" + "10:00" -> { iso: "2026-08-28T10:00:00", label: "28.08.2026, 10:00 Uhr" } */
export function parseMvDateTime(
  date: string | null | undefined,
  time: string | null | undefined,
): { iso: string | null; label: string | null } {
  const m = date?.match(/(\d{2})\.(\d{2})\.(\d{4})/)
  if (!m) return { iso: null, label: null }
  const [, d, mo, y] = m
  const tm = time?.match(/(\d{1,2}):(\d{2})/)
  const hh = tm ? tm[1]!.padStart(2, '0') : '00'
  const mm = tm ? tm[2]! : '00'
  return {
    iso: `${y}-${mo}-${d}T${hh}:${mm}:00`,
    label: `${d}.${mo}.${y}${tm ? `, ${hh}:${mm} Uhr` : ''}`,
  }
}

/** The API's title is "<Aktenzeichen>: <Objektbeschreibung>" — strip the
 *  redundant leading case number so `title` isn't a duplicate of `caseNumber`. */
export function stripAzPrefix(title: string, az: string): string {
  const prefix = `${az}:`
  return title.startsWith(prefix) ? title.slice(prefix.length).trim() : title.trim()
}

/** The grid's `vwert` is 0 for some auctions although the getText free text
 * carries the value. zvg.com also publishes several Grundstücke of the same
 * proceeding in one description (one "Verkehrswert" per lot). In that case
 * the auction card needs the combined value, matching the document extractor's
 * convention for a single auction object made up of several lots. */
export function extractVerkehrswert(
  text: string,
): { eur: number; text: string } | null {
  return extractDescriptionMarketValue(text)
}

/** Kept as an export alias for callers/tests written against the old name. */
export const extractSingleVerkehrswert = extractVerkehrswert

/** A lot that is only a share of a parcel, or a unit within one. */
const SHARED_OWNERSHIP_RE = /Miteigentum|Sondereigentum|Wohnungseigentum|Teileigentum|\d\s*\/\s*\d+[\s-]*(?:ideeller\s+)?Anteil/i

/** Plot size from the register block, where every parcel of the proceeding
 *  has its own "Größe: 1.013 m²" line; the parcels are sold together. */
export function extractPlotSqm(text: string): number | null {
  if (SHARED_OWNERSHIP_RE.test(text)) return null
  const sizes = [...text.matchAll(/^Größe\s*:\s*([\d.,]+\s*(?:m²|ha))/gm)].map((m) => parseAreaValue(m[1]!) ?? 0)
  const total = sizes.reduce((sum, size) => sum + size, 0)
  return total > 0 ? total : null
}

const APPROX = '(?:(?:ca\\.|rd\\.|rund|circa)\\s*)?'
const SQM = '([\\d.]+(?:,\\d+)?)\\s*m²'
const LIVING_RES = [
  // "ca. 107 m² Wohnfläche"
  new RegExp(`${APPROX}${SQM} Wohnfläche`, 'gi'),
  // "Wohnfläche des Wohnhauses beträgt ca. 168 m²", "Wohnfläche insgesamt rund 135 m²"
  new RegExp(
    `(?<![-/])Wohnfläche(?: aller Wohnungen| des Wohnhauses| der \\d+ Wohnungen)?(?: hier| insgesamt| beträgt| von|:)* ${APPROX}${SQM}`,
    'gi',
  ),
]

/** The living area named by the appraiser; null when the text gives several
 *  different ones (separate buildings or floors) or one that cannot be read. */
export function extractLivingSqm(text: string): number | null {
  const flat = text.replace(/\s+/g, ' ')
  const matches = LIVING_RES.flatMap((re) => [...flat.matchAll(re)])
  if ((flat.match(/(?<![-/])Wohnfläche/g)?.length ?? 0) > matches.length) return null
  const values = new Set(matches.map((m) => parseAreaValue(`${m[1]} m²`)))
  return values.size === 1 ? [...values][0]! : null
}

/** getText's response is a single `<div class="divHTML">...</div>` blob of
 *  loosely-closed HTML (<br>, <U>, <B>, <Font Color=red>). Strip tags, keep
 *  line breaks. The API already serves proper UTF-8 (no HTML entities seen in
 *  practice), so no entity decoding is needed here. */
export function stripDivHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
import { extractDescriptionMarketValue } from '~/server/utils/description-market-value'
