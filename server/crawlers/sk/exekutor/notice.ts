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
  newDateIso: string | null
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

/** Labels of the amounts wrap over several cells. */
function amount(cells: readonly string[], labelStart: string): number | null {
  const i = cells.findIndex((c) => c.startsWith(labelStart))
  if (i < 0) return null
  for (const cell of cells.slice(i + 1, i + 4)) {
    const match = /^(\d[\d ]*(?:,\d+)?) ?(?:EUR|€|eur)$/.exec(cell)
    if (match) return Number(match[1]!.replace(/ /g, '').replace(',', '.')) || null
  }
  return null
}

function isoDate(value: string): string | null {
  const m = /(\d{1,2})\. ?(\d{1,2})\. ?(\d{4})/.exec(value)
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null
}

function isoTime(value: string): string {
  const m = /(\d{1,2})[:.](\d{2})/.exec(value)
  return m ? `${m[1]!.padStart(2, '0')}:${m[2]}:00` : '00:00:00'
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

  const numbers = allAfter(cells, 'Číslo parcely:')
  const sizes = allAfter(cells, 'Výmera:')
  const kinds = allAfter(cells, 'Druh:')
  // A building section repeats the number of its parcel, but has no size.
  const parcels = sizes.map((size, i) => ({
    number: numbers[i] ?? '',
    sqm: Number(/^\d+/.exec(size.replace(/ /g, ''))?.[0] ?? 0),
    kind: kinds[i] ?? '',
  }))
  // Only the fractions: the field is free text and may name the owner.
  const shares = allAfter(cells, 'Podiel:').map((s) => s.match(/\d+ ?\/ ?\d+/g)?.join(', ') ?? '')
  const flat = cells.some((c) => /^Byt(?:y:| č)/.test(c))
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
    auctionDateIso: `${date}T${isoTime(after(cells, 'Čas konania dražby:'))}`,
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
  const changes = cells.indexOf('Menené skutočnosti:')
  const moved = changes < 0 ? null
    : /termín\D{0,60}?(\d{1,2}\. ?\d{1,2}\. ?\d{4})(\D{0,20}\d{1,2}[:.]\d{2})?/i.exec(cells.slice(changes + 1, changes + 4).join(' '))
  const date = moved && isoDate(moved[1]!)
  return {
    cancels: after(cells, 'Dražobná vyhláška:').startsWith('Zrušenie'),
    ref: after(cells, 'Číslo zverejnenia v OV:'),
    caseNumber: after(cells, 'Číslo exekučného konania:'),
    originalDate: isoDate(after(cells, 'Dátum konania dražby:')),
    newDateIso: date ? `${date}T${isoTime(moved![2] ?? '')}` : null,
  }
}
