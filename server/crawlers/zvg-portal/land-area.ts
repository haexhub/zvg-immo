import { load, type Cheerio, type CheerioAPI } from 'cheerio'
import { parseAreaValue, parseLocaleNumber } from '~/server/utils/extract/sizes'

type Cell = ReturnType<CheerioAPI>

// Wohnungs-/Teileigentum: the Flurstück size is the whole parcel the unit
// stands on, not land belonging to the unit.
const SHARED_OWNERSHIP_RE = /Wohnungs(?:grund|eigentum)|Teileigentum|(?:Mit|Sonder)eigentum|\bME-Anteil/i
// Objekt/Lage starts with the object type ("Zweifamilienhaus: Straße 3, …").
const NON_PLOT_OBJECT_RE = /^\s*(?:Eigentumswohnung|Wohnung|Teileigentum|(?:Tief)?[Gg]arage|Stellplatz)/i
const PARCEL_RE = /Flurst|\bFlst|Fl\.?\s?St\b/i
// A Grundbuch entry repeated in the description, as opposed to prose about it.
const REGISTER_LINE_RE = /^[-•\s]*(?:lfd\.?\s?Nr|BV|Gemarkung|Flur|Flst)/i
// Lines carrying a building's area or a partial figure are not parcel sizes.
const OTHER_AREA_RE = /wohnfl|wohn-|nutzfl|(?<![a-zäöüß])(?:wfl|nfl|davon)/i
const AREA_HEADER_RE = /^(?:(?:größe|fläche)\s*(?:in\s*)?)?\(?(?:m²|m2|qm)\)?$|^größe$|^hektar$/i

/** Lines of a table cell: paragraphs and <br> separate Grundbuch entries. */
function cellLines(cell: Cell): string[] {
  const copy = cell.clone()
  copy.find('table').remove()
  copy.find('br').replaceWith('\n')
  copy.find('p, div, li').append('\n')
  return copy.text().split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

/** Column sum of the parcel tables some courts paste into the cell (header "m²" or "Hektar"). */
function tableArea($: CheerioAPI, cell: Cell): number {
  let sum = 0
  cell.find('table').each((_, table) => {
    let column = -1
    let width = 0
    let hectare = false
    $(table).find('tr').each((_i, tr) => {
      const texts = $(tr).find('> td, > th').map((_j, td) => $(td).text().replace(/\s+/g, ' ').trim()).get()
      const header = texts.findIndex((t) => AREA_HEADER_RE.test(t))
      if (header >= 0) {
        column = header
        width = texts.length
        hectare = /hektar/i.test(texts[header]!)
        return
      }
      // A merged cell shifts the columns, so only rows shaped like the header count.
      const value = texts.length === width ? texts[column]?.match(/^(\d[\d.,]*)\s*(?:m²|qm|ha)?$/)?.[1] : undefined
      if (!value) return
      // "0,1398" in a Hektar column is a decimal fraction, never a thousands group.
      const n = hectare ? Number(value.replace(',', '.')) * 10_000 : parseLocaleNumber(value)
      if (n != null && Number.isFinite(n)) sum += n
    })
  })
  return sum
}

/**
 * Areas written as text. Two forms: a labelled field per parcel ("Flurstück:
 * 61 b" / "m²: 320", "Hektar: 0,0799"), or the figure inside the entry
 * ("Flurstück 6/2; …; 1220 m²", "Flst. 13/1, …, 411 qm"). With `parcelOnly`
 * (free description text) only figures inside a register entry count.
 */
function textArea(lines: string[], parcelOnly: boolean): number {
  const labelled = new Map<string, number>()
  let parcel = ''
  let district = ''
  for (const line of lines) {
    district = line.match(/Gemarkung:\s*([^;]+?)\s*(?:;|$)/i)?.[1] ?? district
    parcel = line.match(/Flurst(?:ü|ue)ck:\s*([^;]+?)\s*(?:;|$)/i)?.[1] ?? parcel
    const size = line.match(/(?:^|\s)(m²|Hektar):\s*(\d[\d.,]*)/i)
    if (!size) continue
    const n = /hektar/i.test(size[1]!) ? Number(size[2]!.replace(',', '.')) * 10_000 : parseLocaleNumber(size[2]!)
    // The same parcel is listed once per Grundbuch entry.
    if (n != null && Number.isFinite(n)) labelled.set(`${district}|${parcel || labelled.size}`, n)
  }
  if (labelled.size > 0) return [...labelled.values()].reduce((a, b) => a + b, 0)

  if (!lines.some((l) => PARCEL_RE.test(l))) return 0
  let sum = 0
  for (const line of new Set(lines)) {
    if (OTHER_AREA_RE.test(line) || (parcelOnly && !(REGISTER_LINE_RE.test(line) && PARCEL_RE.test(line)))) continue
    for (const [match] of line.matchAll(/(?<![\d.,])\d[\d.]*(?:,\d+)?\s*(?:m²|m2|qm|ha|Ar)(?![a-zäöü²\d])/g)) {
      const ar = match.match(/^([\d.,]+)\s*Ar$/)
      sum += (ar ? (parseLocaleNumber(ar[1]!) ?? 0) * 100 : parseAreaValue(match)) ?? 0
    }
  }
  return sum
}

function rowCell($: CheerioAPI, label: RegExp): Cell {
  return $('tr')
    .filter((_, tr) => label.test($(tr).find('> td').first().text().trim()))
    .first()
    .find('> td')
    .eq(1) as Cell
}

/**
 * Plot size of the auctioned object from the portal's Grundbuch cell, falling
 * back to parcel entries repeated in the description. Only the ZVG portal
 * lists the size like this, so this lives in its crawler and not in the shared
 * text rules.
 */
export function parseGrundbuchLandAreaSqm(html: string): number | null {
  const $ = load(html)
  if (NON_PLOT_OBJECT_RE.test(rowCell($, /^Objekt\/Lage:?$/).text())) return null
  const grundbuch = rowCell($, /^Grundbuch:?$/)
  const description = rowCell($, /^Beschreibung:?$/)
  for (const [cell, parcelOnly] of [[grundbuch, false], [description, true]] as const) {
    if (SHARED_OWNERSHIP_RE.test(`${grundbuch.text()} ${cell.text()}`)) return null
    const area = tableArea($, cell) || textArea(cellLines(cell), parcelOnly)
    if (area > 0) return Math.round(area)
  }
  return null
}
