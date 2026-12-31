// What fills the disk, as far as the app can see it. Too slow for a page load:
// the hourly ops-sample task measures it.

import { lstat, opendir } from 'node:fs/promises'
import { join } from 'node:path'
import { getPool } from './db'

const LARGEST_TABLES = 5

export interface DiskBreakdown {
  /** The offloaded auction photos in Supabase Storage. */
  photos: number | null
  /** Archived crawl snapshots in Supabase Storage. */
  rawArchive: number | null
  database: number | null
  tables: { name: string; bytes: number }[] | null
  cache: number | null
}

// Only a vanished entry is skipped; anything else would give a too small total.
function vanished(err: unknown): number {
  if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 0
  throw err
}

/** Bytes occupied by the files below `path`; a file that vanishes while
 *  walking is skipped, any other read error fails the whole measurement. */
export async function directorySize(path: string): Promise<number> {
  let total = 0
  for await (const entry of await opendir(path)) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) total += await directorySize(child).catch(vanished)
    else total += await lstat(child).then((stats) => stats.blocks * 512, vanished)
  }
  return total
}

/** `imagesBucket`, `archiveBucket`: the storage buckets holding the photos and
 *  the raw archive; null when not uploaded, so storage holds none of them. */
export async function readDiskBreakdown(
  cachePath = join(process.cwd(), '.cache_zvg'),
  imagesBucket: string | null = null,
  archiveBucket: string | null = null,
): Promise<DiskBreakdown> {
  const db = getPool()
  const query = async <T>(sql: string, params: unknown[] = []): Promise<T[] | null> => {
    if (!db) return null
    try {
      return (await db.query(sql, params)).rows as T[]
    } catch (err) {
      console.warn(`[disk-usage] ${(err as Error).message}`)
      return null
    }
  }
  const bucketSize = async (bucket: string | null): Promise<number | null> => {
    if (!bucket) return 0
    const rows = await query<{ bytes: string }>(
      `SELECT coalesce(sum((metadata->>'size')::bigint), 0) AS bytes FROM storage.objects WHERE bucket_id = $1`,
      [bucket],
    )
    return rows?.[0] ? Number(rows[0].bytes) : null
  }
  const [photos, rawArchive, database, tables, cache] = await Promise.all([
    bucketSize(imagesBucket),
    bucketSize(archiveBucket),
    query<{ bytes: string }>('SELECT pg_database_size(current_database()) AS bytes'),
    query<{ name: string; bytes: string }>(
      `SELECT c.oid::regclass::text AS name, pg_total_relation_size(c.oid) AS bytes
       FROM pg_class c WHERE c.relkind = 'r' ORDER BY 2 DESC LIMIT ${LARGEST_TABLES}`,
    ),
    directorySize(cachePath).catch(() => null),
  ])
  return {
    photos,
    rawArchive,
    database: database?.[0] ? Number(database[0].bytes) : null,
    tables: tables?.map((row) => ({ name: row.name, bytes: Number(row.bytes) })) ?? null,
    cache,
  }
}
