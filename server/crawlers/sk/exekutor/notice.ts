import { load } from 'cheerio'

export interface Announcement {
  caseNumber: string
  /** Wall-clock start, YYYY-MM-DDTHH:mm:ss. */
  auctionDateIso: string
  title: string
  address: string | null
  description: string
  /** Null unless the whole property is sold: parcel sizes of a share or of a
   *  block of flats say nothing about what is on offer. */
  landAreaSqm: number | null
  startingBid: number | null
  marketValue: number | null
}

export interface Correction {
  cancels: boolean
  /** Publication number of the notice being corrected. */
  ref: string
  caseNumber: string
  /** YYYY-MM-DD */
  originalDate: string | null
  /** YYYY-MM-DD */
  newDate: string | null
  /** HH:mm:ss; null keeps the announced time. */
  newTime: string | null
}

/** The notices are report tables, a label in one cell and its value in the next.
 *  Owners are listed too and are never read. */
function readCells(html: string): string[] {
  const $ = load(html)
  const cells = $('td').toArray().map((td) => $(td).text().replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (!cells.some((c) => c.startsWith('Číslo exekučného konania'))) throw new Error('Obchodný vestník: not a notice page')
  return cells
}

const after = (cells: readonly string[], label: string) => {
  const i = cells.indexOf(label)
  return i < 0 ? '' : cells[i + 1] ?? ''
}

const allAfter = (cells: readonly string[], label: string) =>
  cells.flatMap((c, i) => (c === label ? cells[i + 1] ?? [] : []))

/** Labels of the amounts wrap over several cells. A notice with several
 *  property blocks states one amount in each, so they add up. */
function amount(cells: readonly string[], labelStart: string): number | null {
  let sum = 0
  cells.forEach((label, i) => {
    if (!label.startsWith(labelStart)) return
    for (const cell of cells.slice(i + 1, i + 4)) {
      const match = /^(\d[\d ]*(?:,\d+)?) ?(?:EUR|€|eur)$/.exec(cell)
      if (match) {
        sum += Number(match[1]!.replace(/ /g, '').replace(',', '.'))
        return
      }
    }
  })
  return Math.round(sum * 100) / 100 || null
}

/** Every "Výmera:" belongs to the parcel number last stated before it; building
 *  sections state a number too, without a size. */
function readParcels(cells: readonly string[]) {
  const parcels: { number: string; sqm: number; kind: string }[] = []
  let number = ''
  cells.forEach((cell, i) => {
    const value = cells[i + 1] ?? ''
    if (cell === 'Číslo parcely:') number = value
    if (cell === 'Výmera:') parcels.push({ number, sqm: Number(/^\d+/.exec(value.replace(/ /g, ''))?.[0] ?? 0), kind: '' })
    if (cell === 'Druh:' && parcels.length) parcels.at(-1)!.kind ||= value
  })
  return parcels
}

function isoDate(value: string): string | null {
  const m = /(\d{1,2})\. ?(\d{1,2})\. ?(\d{4})/.exec(value)
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null
}

function isoTime(value: string): string | null {
  const m = /(\d{1,2})[:.](\d{2})/.exec(value)
  return m ? `${m[1]!.padStart(2, '0')}:${m[2]}:00` : null
}

/** The new term of a change ("termín konania dražby z … na …") or of a
 *  corrected error. Both are free text. */
function movedTo(cells: readonly string[]): { newDate: string | null; newTime: string | null } {
  const start = cells.findIndex((c) => c === 'Menené skutočnosti:' || c === 'Správne znenie textu:')
  const text = start < 0 ? '' : cells.slice(start + 1, start + 4).join(' ').split(/-? ?všetky|Dôvody|Dátum vykonanej/i)[0]!
  const term = /(?:termín(?: konania)? dražby|termín konania|Dátum konania dražby)(.*)/i.exec(text)?.[1] ?? ''
  const last = [...term.matchAll(/(\d{1,2}\. ?\d{1,2}\. ?\d{4})((?:(?!\d{1,2}\. ?\d{1,2}\.)\D){0,20}\d{1,2}[:.]\d{2})?/g)].at(-1)
  return { newDate: last ? isoDate(last[1]!) : null, newTime: last?.[2] ? isoTime(last[2]) : null }
}

/** Some notices put the cadastre's code in front: "10 - rodinný dom". */
const capitalize = (kind: string) => {
  const s = kind.replace(/^\d+ ?[-–] ?/, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Null for movable property. */
export function parseAnnouncement(html: string): Announcement | null {
  const cells = readCells(html)
  const municipality = after(cells, 'Obec:')
  if (!cells.includes('Kataster:')) return null
  const date = isoDate(after(cells, 'Dátum konania dražby:'))
  if (!date) return null

  const parcels = readParcels(cells)
  // Only the fractions: the field is free text and may name the owner.
  const shares = allAfter(cells, 'Podiel:').map((s) => s.match(/\d+ ?\/ ?\d+/g)?.join(', ') ?? '')
  // Free text is only searched for the word, never stored.
  const flat = cells.some((c) => /^Byty:|\bbyt č|izbov\S+ byt(?![a-zá-ž])/i.test(c))
  const whole = shares.length > 0 && shares.every((s) => /^1\/1(?!\d)/.test(s))
  // The cadastre also states kinds as bare code numbers.
  const named = (kind: string) => kind !== '' && !/^\d+\.?$/.test(kind)
  const building = allAfter(cells, 'Druh stavby:').find(named)
  const largest = [...parcels].sort((a, b) => b.sqm - a.sqm).map((p) => p.kind).find(named)

  // The first "Obec:" may belong to the executor's office; take the one of the property.
  const at = cells.indexOf('Kataster:')
  const place = cells.slice(0, at)
  const town = place[place.lastIndexOf('Obec:') + 1] ?? municipality
  const district = place[place.lastIndexOf('Okres:') + 1]?.replace(/^Okres /, '')

  const description = [
    `Kataster ${after(cells, 'Kataster:')}, list vlastníctva ${after(cells, 'Číslo listu vlastníctva:')}.`,
    parcels.length ? `Parcely: ${parcels.map((p) => `${p.number} (${p.sqm} m², ${p.kind})`).join('; ')}.` : '',
    shares.some(Boolean) ? `Podiel: ${shares.filter(Boolean).join(', ')}` : '',
  ].filter(Boolean).join(' ')

  return {
    caseNumber: after(cells, 'Číslo exekučného konania:'),
    auctionDateIso: `${date}T${isoTime(after(cells, 'Čas konania dražby:')) ?? '00:00:00'}`,
    title: building ? capitalize(building) : flat ? 'Byt' : largest ? capitalize(largest) : 'Nehnuteľnosť',
    address: town ? `${town}${district ? `, okres ${district}` : ''}` : null,
    description,
    landAreaSqm: whole && !flat ? parcels.reduce((sum, p) => sum + p.sqm, 0) || null : null,
    startingBid: amount(cells, 'Najnižšie podanie'),
    marketValue: amount(cells, 'Všeobecná hodnota'),
  }
}

export function parseCorrection(html: string): Correction {
  const cells = readCells(html)
  return {
    cancels: after(cells, 'Dražobná vyhláška:').startsWith('Zrušenie'),
    ref: after(cells, 'Číslo zverejnenia v OV:'),
    caseNumber: after(cells, 'Číslo exekučného konania:'),
    originalDate: isoDate(after(cells, 'Dátum konania dražby:')),
    ...movedTo(cells),
  }
}
