// What fills the disk, as far as the app can see it. Too slow for a page load:
// the hourly ops-sample task measures it.

import { lstat, opendir } from 'node:fs/promises'
import { join } from 'node:path'
import { getPool } from './db'

const LARGEST_TABLES = 5

export interface DiskBreakdown {
  /** Objects in Supabase Storage, i.e. the offloaded auction photos. */
  photos: number | null
  database: number | null
  tables: { name: string; bytes: number }[]
  cache: number | null
}

/** Bytes occupied by the files below `path`; a file that vanishes while
 *  walking is skipped. */
export async function directorySize(path: string): Promise<number> {
  let total = 0
  for await (const entry of await opendir(path)) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) total += await directorySize(child).catch(() => 0)
    else total += await lstat(child).then((stats) => stats.blocks * 512, () => 0)
  }
  return total
}

export async function readDiskBreakdown(cachePath = join(process.cwd(), '.cache_zvg')): Promise<DiskBreakdown> {
  const db = getPool()
  const query = async <T>(sql: string): Promise<T[] | null> => {
    if (!db) return null
    try {
      return (await db.query(sql)).rows as T[]
    } catch (err) {
      console.warn(`[disk-usage] ${(err as Error).message}`)
      return null
    }
  }
  const [photos, database, tables, cache] = await Promise.all([
    query<{ bytes: string }>(`SELECT coalesce(sum((metadata->>'size')::bigint), 0) AS bytes FROM storage.objects`),
    query<{ bytes: string }>('SELECT pg_database_size(current_database()) AS bytes'),
    query<{ name: string; bytes: string }>(
      `SELECT c.oid::regclass::text AS name, pg_total_relation_size(c.oid) AS bytes
       FROM pg_class c WHERE c.relkind = 'r' ORDER BY 2 DESC LIMIT ${LARGEST_TABLES}`,
    ),
    directorySize(cachePath).catch(() => null),
  ])
  return {
    photos: photos?.[0] ? Number(photos[0].bytes) : null,
    database: database?.[0] ? Number(database[0].bytes) : null,
    tables: (tables ?? []).map((row) => ({ name: row.name, bytes: Number(row.bytes) })),
    cache,
  }
}
