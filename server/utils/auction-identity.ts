// The auction identity row (table `auctions`): mapping and insert. Kept apart
// from current-auctions.ts so that crawlers, which have to create the row before
// they archive a detail page (foreign key), do not import its background tasks.

import type { Pool } from 'pg'
import type { Auction } from '~/types/auction'
import { getPool } from './db'
import { usableCoordinates } from './coordinates'

const COLUMNS = [
  'platform',
  'external_id',
  'country',
  'region',
  'authority',
  'case_number',
  'title',
  'auction_date_iso',
  'auction_date_text',
  'cancelled',
  'lat',
  'lng',
  'updated_at',
] as const

export type CurrentAuctionRow = {
  platform: string
  external_id: string
  country: string
  region: string
  authority: string
  case_number: string
  title: string | null
  auction_date_iso: string | null
  auction_date_text: string | null
  cancelled: boolean
  lat: number | null
  lng: number | null
  updated_at: string
}

export function auctionToCurrentRow(a: Auction, updatedAt: string): CurrentAuctionRow {
  return {
    platform: a.platform,
    external_id: a.externalId,
    country: a.country,
    region: a.region,
    authority: a.authority,
    case_number: a.caseNumber,
    title: a.title,
    // Wall clock at the auction place, read as UTC (lib/auction-time.ts).
    auction_date_iso: a.auctionDateIso,
    auction_date_text: a.auctionDateText,
    cancelled: a.cancelled,
    // Last line of defence for every crawler: 0/0 means "no location".
    lat: usableCoordinates(a.lat, a.lng)?.lat ?? null,
    lng: usableCoordinates(a.lat, a.lng)?.lng ?? null,
    updated_at: updatedAt,
  }
}

const UPDATE_COLUMNS = COLUMNS.filter((column) => column !== 'platform' && column !== 'external_id')
export const CHUNK_SIZE = 500

/**
 * Creates missing identities without changing an existing row. This runs
 * before artifact writers so their foreign keys always have a parent.
 */
export async function ensureAuctionIdentity(auctions: Auction[]): Promise<void> {
  const db = getPool()
  if (!db || auctions.length === 0) return
  const rows = dedupeRows(auctions, new Date().toISOString())
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    await insertChunk(db, rows.slice(i, i + CHUNK_SIZE), false)
  }
}

export function dedupeRows(auctions: Auction[], updatedAt: string): CurrentAuctionRow[] {
  const deduped = new Map<string, CurrentAuctionRow>()
  for (const auction of auctions) {
    const row = auctionToCurrentRow(auction, updatedAt)
    deduped.set(`${row.platform}:${row.external_id}`, row)
  }
  return [...deduped.values()]
}

export async function insertChunk(db: Pool, rows: CurrentAuctionRow[], update: boolean): Promise<void> {
  const values: unknown[] = []
  const tuples = rows.map((row) => {
    const placeholders = COLUMNS.map((column) => {
      values.push(row[column])
      return `$${values.length}`
    })
    return `(${placeholders.join(', ')})`
  })
  const conflict = update
    ? `DO UPDATE SET ${UPDATE_COLUMNS.map((column) => `${column} = EXCLUDED.${column}`).join(', ')}`
    : 'DO NOTHING'
  await db.query(
    `INSERT INTO auctions (${COLUMNS.join(', ')}) VALUES ${tuples.join(', ')}
     ON CONFLICT (platform, external_id) ${conflict}`,
    values,
  )
}
