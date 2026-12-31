// The hourly server measurements behind /settings/dashboard.

import { getPool } from './db'
import { readDiskBreakdown, type DiskBreakdown } from './disk-usage'
import { readHostMetrics } from './host-metrics'

const RETENTION_DAYS = 90

export interface LatestSample {
  sampledAt: string
  breakdown: DiskBreakdown
}

/** Measures and stores this hour's row; a second run within the hour replaces it. */
export async function captureOpsSample(): Promise<boolean> {
  const db = getPool()
  if (!db) return false
  const [metrics, breakdown] = await Promise.all([readHostMetrics(), readDiskBreakdown()])
  await db.query(
    `INSERT INTO ops_samples (sampled_at, disk_total, disk_used, memory_used, swap_used, load15, breakdown)
     VALUES (date_trunc('hour', now()), $1, $2, $3, $4, $5, $6)
     ON CONFLICT (sampled_at) DO UPDATE SET disk_total = EXCLUDED.disk_total, disk_used = EXCLUDED.disk_used,
       memory_used = EXCLUDED.memory_used, swap_used = EXCLUDED.swap_used, load15 = EXCLUDED.load15,
       breakdown = EXCLUDED.breakdown`,
    [metrics.disk?.total ?? null, metrics.disk?.used ?? null, metrics.memory?.used ?? null,
      metrics.swap?.used ?? null, metrics.load?.load15 ?? null, JSON.stringify(breakdown)],
  )
  await db.query(`DELETE FROM ops_samples WHERE sampled_at < now() - interval '${RETENTION_DAYS} days'`)
  return true
}

export async function readLatestOpsSample(): Promise<LatestSample | null> {
  const db = getPool()
  if (!db) return null
  const { rows } = await db.query<{ sampled_at: Date; breakdown: DiskBreakdown }>(
    'SELECT sampled_at, breakdown FROM ops_samples ORDER BY sampled_at DESC LIMIT 1',
  )
  return rows[0] ? { sampledAt: rows[0].sampled_at.toISOString(), breakdown: rows[0].breakdown } : null
}

export async function readDiskHistory(): Promise<{ at: number; used: number }[]> {
  const db = getPool()
  if (!db) return []
  const { rows } = await db.query<{ sampled_at: Date; disk_used: string }>(
    'SELECT sampled_at, disk_used FROM ops_samples WHERE disk_used IS NOT NULL ORDER BY sampled_at',
  )
  return rows.map((row) => ({ at: row.sampled_at.getTime(), used: Number(row.disk_used) }))
}
