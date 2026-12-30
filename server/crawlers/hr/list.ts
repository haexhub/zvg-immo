import type { Auction } from '~/types/auction'
import { COUNTRY, HR_BASE, PLATFORM_ID } from './constants'
import { parseCsv } from './csv'
import { fetchHr } from './fetch'

/** One row of the register's "announced" (najava) or "running" (tijek) list. */
export interface HrListed {
  idNdmt: number
  uuid: string
}

const COLUMNS = [
  'Nadležno tijelo', 'Poslovni broj spisa', 'Opis', 'Vrsta predmeta prodaje', 'Utvrđena vrijednost',
  'ID nadmetanja', 'Datum i vrijeme završetka nadmetanja', 'Početna cijena za nadmetanje', 'Iznos jamčevine',
] as const

type Row = Record<(typeof COLUMNS)[number], string>

function amount(raw: string): number | null {
  const n = Number.parseFloat(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

function mapRow(row: Row, uuid: string): Auction {
  const value = amount(row['Utvrđena vrijednost'])
  const end = row['Datum i vrijeme završetka nadmetanja'].trim().replace(' ', 'T') || null
  const detailUrl = `${HR_BASE}/predmet_prodaje/${uuid}`
  return {
    platform: PLATFORM_ID,
    country: COUNTRY,
    region: '',
    externalId: row['ID nadmetanja'],
    caseNumber: row['Poslovni broj spisa'],
    authority: row['Nadležno tijelo'],
    // The export names no kind of property; the detail page does.
    title: 'Nekretnina',
    address: null,
    marketValue: value,
    marketValueEur: value,
    marketValueText: null,
    currency: 'EUR',
    startingBid: amount(row['Početna cijena za nadmetanje']),
    sourceSecurityDeposit: amount(row['Iznos jamčevine']),
    auctionDateIso: end,
    auctionDateText: null,
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl,
    pdfUrlUpstream: null,
    detailUrlUpstream: detailUrl,
    attachments: [],
    description: row.Opis || null,
    photoCount: 0,
    thumbnailUrl: null,
  }
}

/** The export holds every sale ever; only rows the register lists as announced
 *  or running are current, and only those have a detail link. */
export function buildHrAuctions(csv: string, listed: readonly HrListed[]): Auction[] {
  const rows = parseCsv(csv) as Row[]
  const missing = COLUMNS.filter((name) => rows[0]?.[name] === undefined)
  if (missing.length > 0) throw new Error(`ponip.fina.hr: CSV without column ${missing.join(', ')}`)
  const uuids = new Map(listed.map((l) => [String(l.idNdmt), l.uuid]))
  return rows.flatMap((row) => {
    const uuid = uuids.get(row['ID nadmetanja'])
    return uuid && row['Vrsta predmeta prodaje'] === 'nekretnina' ? [mapRow(row, uuid)] : []
  })
}

async function fetchListed(kind: 'najava' | 'tijek'): Promise<HrListed[]> {
  const body = JSON.parse(await fetchHr(`/pregled/${kind}`)) as HrListed[]
  if (!Array.isArray(body) || body.some((l) => !l?.uuid || !l.idNdmt)) {
    throw new Error(`ponip.fina.hr: unexpected ${kind} list`)
  }
  return body
}

export async function fetchAllListings(): Promise<Auction[]> {
  const [announced, running] = await Promise.all([fetchListed('najava'), fetchListed('tijek')])
  // ~10 MB: the only source of description and value.
  return buildHrAuctions(await fetchHr('/preuzmi/csv', 120_000), [...announced, ...running])
}
