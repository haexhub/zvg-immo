// The processing figures of /settings/dashboard, read from the tables the
// pipeline already writes.

import { getPool } from './db'
import { RETENTION_DAYS } from './task-run-errors'

export const DASHBOARD_RANGES = { '24h': 1, '7d': 7, '30d': 30 } as const
export type DashboardRange = keyof typeof DASHBOARD_RANGES

const TOP_ERRORS = 10

export interface ModelCalls {
  provider: string
  model: string
  calls: number
  failed: number
  costUsd: number | null
  /** Successful calls without a price, missing from `costUsd`. */
  unpricedCalls: number
}

export interface BacklogRow {
  country: string
  kind: 'crawl' | 'llm' | 'osm'
  open: number
  /** Change of `open` against the reading at the start of the range; null without one. */
  change: number | null
  /** Days until it is worked off at that pace; null unless it shrinks. */
  etaDays: number | null
}

/** A part that could not be read is null. */
export interface ProcessingFigures {
  detailsFetched: number | null
  models: ModelCalls[] | null
  errors: { task: string; category: string; count: number }[] | null
  backlog: BacklogRow[] | null
}

export interface SnapshotReading {
  country: string
  kind: BacklogRow['kind']
  day: string
  open: number
}

/** Latest reading per country and stage, compared with the newest one that is
 *  at least `days` old (or the oldest there is). */
export function backlogFrom(readings: readonly SnapshotReading[], days: number): BacklogRow[] {
  const byKey = new Map<string, SnapshotReading[]>()
  for (const reading of readings) {
    const key = `${reading.country}:${reading.kind}`
    byKey.set(key, [...byKey.get(key) ?? [], reading])
  }
  const time = (reading: SnapshotReading) => Date.parse(`${reading.day}T00:00:00Z`)
  // A country without a reading for more than a day has nothing left in that
  // stage. One day of slack: today's snapshot is written country by country.
  const newest = new Map<string, number>()
  for (const reading of readings) newest.set(reading.kind, Math.max(newest.get(reading.kind) ?? 0, time(reading)))
  const rows: BacklogRow[] = []
  for (const series of byKey.values()) {
    series.sort((a, b) => time(a) - time(b))
    const latest = series.at(-1)!
    if (newest.get(latest.kind)! - time(latest) > 86_400_000) continue
    const earlier = series.slice(0, -1)
    const start = earlier.findLast((reading) => time(latest) - time(reading) >= days * 86_400_000) ?? earlier[0]
    const change = start ? latest.open - start.open : null
    const perDay = start && change != null ? -change / ((time(latest) - time(start)) / 86_400_000) : 0
    if (latest.open === 0 && !change) continue
    rows.push({
      country: latest.country,
      kind: latest.kind,
      open: latest.open,
      change,
      etaDays: perDay > 0 && latest.open > 0 ? Math.ceil(latest.open / perDay) : null,
    })
  }
  return rows.sort((a, b) => b.open - a.open)
}

export async function readProcessingFigures(range: DashboardRange): Promise<ProcessingFigures> {
  const db = getPool()
  const days = DASHBOARD_RANGES[range]
  const query = async <T>(sql: string): Promise<T[] | null> => {
    if (!db) return null
    try {
      return (await db.query(sql, [days])).rows as T[]
    } catch (err) {
      console.warn(`[dashboard] ${(err as Error).message}`)
      return null
    }
  }
  const since = `now() - make_interval(days => $1)`
  const [details, models, errors, snapshots] = await Promise.all([
    query<{ count: string }>(`SELECT count(*) AS count FROM auction_fetch_state WHERE detail_fetched_at >= ${since}`),
    query<{ provider: string; model: string; calls: string; failed: string; cost: number | null; unpriced: string }>(
      `SELECT provider, model, count(*) AS calls, count(*) FILTER (WHERE status = 'failed') AS failed,
              sum(cost_usd) AS cost,
              count(*) FILTER (WHERE status <> 'failed' AND cost_usd IS NULL) AS unpriced
       FROM llm_usage_events WHERE occurred_at >= ${since} GROUP BY provider, model ORDER BY count(*) DESC`,
    ),
    query<{ task: string; category: string; count: string }>(
      // A task only prunes its own rows, so older ones can linger.
      `SELECT task, category, count(*) AS count FROM task_run_errors
       WHERE created_at >= now() - make_interval(days => LEAST($1::int, ${RETENTION_DAYS}))
       GROUP BY task, category ORDER BY count(*) DESC LIMIT ${TOP_ERRORS}`,
    ),
    // One day more than the range, so there is a reading to compare with.
    query<SnapshotReading>(
      `SELECT country, kind, to_char(snapshot_date, 'YYYY-MM-DD') AS day, open
       FROM status_daily_snapshots
       WHERE kind IN ('crawl', 'llm', 'osm') AND snapshot_date >= current_date - ($1::int + 2)`,
    ),
  ])
  return {
    detailsFetched: details ? Number(details[0]?.count ?? 0) : null,
    models: models?.map((row) => ({
      provider: row.provider, model: row.model, calls: Number(row.calls), failed: Number(row.failed), costUsd: row.cost,
      unpricedCalls: Number(row.unpriced),
    })) ?? null,
    errors: errors?.map((row) => ({ ...row, count: Number(row.count) })) ?? null,
    backlog: snapshots ? backlogFrom(snapshots, days) : null,
  }
}
