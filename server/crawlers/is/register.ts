import type { Auction } from '~/types/auction'
import { REGISTER_URL, UA } from './constants'

/** One property's figures from the purchase register (kaupskrá) of the
 *  housing authority HMS. It only lists properties that have been sold before,
 *  one row per contract. */
export interface RegisterEntry {
  contractDate: string
  /** Official valuation at that contract and today, in thousand ISK. */
  valuationThen: number | null
  valuationNow: number | null
  yearBuilt: number | null
  unitAreaSqm: number | null
  /** Converted from the row's unit (`m²` or `ha`). */
  plotAreaSqm: number | null
  kind: string
}

/** The register's `TEGUND` in the wording the extraction rules understand. */
const KINDS: Readonly<Record<string, { label: string; dwelling: boolean }>> = {
  'Fjölbýli': { label: 'Eigentumswohnung', dwelling: true },
  'Einbýli': { label: 'Einfamilienhaus', dwelling: true },
  'Sérbýli': { label: 'Reihenhaus', dwelling: true },
  'Sumarhús': { label: 'Einfamilienhaus (Ferienhaus)', dwelling: true },
  'Atvinnuhúsnæði': { label: 'Gewerbeobjekt', dwelling: false },
  'Bílskúr/skúr': { label: 'Garage', dwelling: false },
}

/** A valuation that fell below this share of the one at the last contract means
 *  the building changed since (demolished, split up): size and year are stale. */
const COLLAPSED_VALUATION = 0.5

const positive = (value: string | undefined): number | null => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** `LOD_FLMEIN`; a plot without a known unit is dropped. */
const PLOT_UNITS: Readonly<Record<string, number>> = { 'm²': 1, ha: 10_000 }

function plotAreaSqm(value: string | undefined, unit: string | undefined): number | null {
  const area = positive(value)
  const factor = PLOT_UNITS[unit ?? '']
  return area != null && factor != null ? Math.round(area * factor) : null
}

async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  // Latin-1 is single-byte, so a chunk boundary never splits a character.
  const decoder = new TextDecoder('latin1')
  let rest = ''
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n')
    rest = parts.pop()!
    for (const part of parts) yield part.replace(/\r$/, '')
  }
  if (rest) yield rest
}

/** Streams the ~50 MB register and keeps the latest contract of each wanted
 *  property number. */
export async function fetchRegisterEntries(wanted: ReadonlySet<string>): Promise<Map<string, RegisterEntry>> {
  const res = await fetch(REGISTER_URL, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(120_000),
  })
  if (!res.ok || !res.body) throw new Error(`HMS kaupskrá: HTTP ${res.status}`)

  const found = new Map<string, RegisterEntry>()
  let columns: string[] | null = null
  for await (const line of lines(res.body)) {
    const cells = line.split(';')
    if (!columns) {
      columns = cells
      if (!columns.includes('FASTNUM')) throw new Error('HMS kaupskrá: unexpected header')
      continue
    }
    const cell = (name: string) => cells[columns!.indexOf(name)]?.trim()
    const id = cell('FASTNUM')
    if (!id || !wanted.has(id)) continue
    const contractDate = cell('UTGDAG')?.slice(0, 10) ?? ''
    if ((found.get(id)?.contractDate ?? '') > contractDate) continue
    found.set(id, {
      contractDate,
      valuationThen: positive(cell('FASTEIGNAMAT')),
      valuationNow: positive(cell('FASTEIGNAMAT_GILDANDI')),
      yearBuilt: positive(cell('BYGGAR')),
      unitAreaSqm: positive(cell('EINFLM')),
      plotAreaSqm: plotAreaSqm(cell('LOD_FLM'), cell('LOD_FLMEIN')),
      kind: cell('TEGUND') ?? '',
    })
  }
  return found
}

const number = (n: number) => n.toLocaleString('de-DE')

/** Adds the register figures to a listing. The official valuation becomes its
 *  price (labelled as such, see `lib/official-value.ts`) unless it covers more
 *  than what is sold or is known to be stale. */
export function applyRegisterEntry(auction: Auction, entry: RegisterEntry): void {
  // "50 % ehl." = only a share is sold, the register describes the whole.
  const share = /\behl\b/i.test(auction.address ?? '')
  const stale = entry.valuationThen != null && entry.valuationNow != null &&
    entry.valuationNow < entry.valuationThen * COLLAPSED_VALUATION
  const kind = KINDS[entry.kind]
  const area = stale ? null : entry.unitAreaSqm

  if (!share && !stale && kind?.dwelling) {
    if (area != null) auction.sourceLivingAreaSqm = area
    // Elsewhere the plot is shared by the whole building.
    if (entry.kind === 'Einbýli' && entry.plotAreaSqm != null) auction.sourceLandAreaSqm = entry.plotAreaSqm
  }

  if (share || stale) {
    // Explicit "no price": the merge must not bring an earlier one back.
    auction.marketValue = null
  } else if (entry.valuationNow != null) {
    auction.marketValue = entry.valuationNow * 1000
    auction.currency = 'ISK'
    auction.marketValueText = `${number(auction.marketValue)} ISK`
  }

  const facts = [
    kind ? `Objektart: ${kind.label}` : null,
    area != null ? `Fläche laut Register: ${number(area)} m²` : null,
    !stale && entry.yearBuilt != null ? `Baujahr: ${entry.yearBuilt}` : null,
    entry.valuationNow != null
      ? `Amtlicher Immobilienwert (fasteignamat, kein Gutachtenwert): ${number(entry.valuationNow * 1000)} ISK`
      : null,
    share ? 'Versteigert wird nur ein Anteil; die Angaben betreffen das gesamte Objekt.' : null,
    `Quelle: HMS kaupskrá fasteigna, letzter Kaufvertrag ${entry.contractDate.split('-').reverse().join('.')}`,
  ]
  auction.description = [auction.description, ...facts].filter(Boolean).join('\n')
}
