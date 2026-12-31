// The hourly server measurements behind /settings/dashboard.

import { getPool } from './db'
import { readDiskBreakdown, type DiskBreakdown } from './disk-usage'
import { readHostMetrics } from './host-metrics'

const RETENTION_DAYS = 90

export interface LatestSample {
  sampledAt: string
  /** Disk bytes used when the breakdown was measured. */
  diskUsed: number | null
  breakdown: DiskBreakdown
}

/** Measures and stores this hour's row unless there already is one. */
export async function captureOpsSample(): Promise<boolean> {
  const db = getPool()
  if (!db) return false
  // Measuring is expensive: at most once per hour, also across boot and cron.
  const done = await db.query(`SELECT 1 FROM ops_samples WHERE sampled_at = date_trunc('hour', now())`)
  if (done.rows.length > 0) return false
  const { imagesBucket, storageBucket } = useRuntimeConfig() as { imagesBucket?: string; storageBucket?: string }
  const [metrics, breakdown] = await Promise.all([
    readHostMetrics(),
    readDiskBreakdown(undefined, imagesBucket || null, storageBucket || null),
  ])
  await db.query(
    `INSERT INTO ops_samples (sampled_at, disk_total, disk_used, memory_used, swap_used, load15, breakdown)
     VALUES (date_trunc('hour', now()), $1, $2, $3, $4, $5, $6)
     ON CONFLICT (sampled_at) DO NOTHING`,
    [metrics.disk?.total ?? null, metrics.disk?.used ?? null, metrics.memory?.used ?? null,
      metrics.swap?.used ?? null, metrics.load?.load15 ?? null, JSON.stringify(breakdown)],
  )
  await db.query(`DELETE FROM ops_samples WHERE sampled_at < now() - interval '${RETENTION_DAYS} days'`)
  return true
}

export async function readLatestOpsSample(): Promise<LatestSample | null> {
  const db = getPool()
  if (!db) return null
  const { rows } = await db.query<{ sampled_at: Date; disk_used: string | null; breakdown: DiskBreakdown }>(
    'SELECT sampled_at, disk_used, breakdown FROM ops_samples ORDER BY sampled_at DESC LIMIT 1',
  )
  const row = rows[0]
  return row
    ? { sampledAt: row.sampled_at.toISOString(), diskUsed: row.disk_used == null ? null : Number(row.disk_used), breakdown: row.breakdown }
    : null
}

export async function readDiskHistory(): Promise<{ at: number; used: number }[]> {
  const db = getPool()
  if (!db) return []
  const { rows } = await db.query<{ sampled_at: Date; disk_used: string }>(
    'SELECT sampled_at, disk_used FROM ops_samples WHERE disk_used IS NOT NULL ORDER BY sampled_at',
  )
  return rows.map((row) => ({ at: row.sampled_at.getTime(), used: Number(row.disk_used) }))
}
