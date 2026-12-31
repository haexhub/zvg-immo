// The server figures of /settings/dashboard and of the problem list: live
// values are cheap to read, the disk breakdown comes from the hourly sample.

import { daysUntilFull } from '~/lib/ops-thresholds'
import { readHostMetrics, type HostMetrics } from './host-metrics'
import { readRecentStarts } from './operations-status'
import { readDiskHistory, readLatestOpsSample, type LatestSample } from './ops-samples'

export interface ServerFigures extends HostMetrics {
  restarts24h: number | null
  sample: LatestSample | null
  /** Disk bytes used over time, one point per day (its last measurement). */
  history: { day: string; used: number }[]
  daysUntilFull: number | null
}

export async function readServerFigures(now = Date.now()): Promise<ServerFigures> {
  const unavailable = <T>(fallback: T) => (err: unknown): T => {
    console.warn(`[dashboard] ${(err as Error).message}`)
    return fallback
  }
  const [metrics, starts, sample, samples] = await Promise.all([
    readHostMetrics(),
    readRecentStarts(),
    readLatestOpsSample().catch(unavailable(null)),
    readDiskHistory().catch(unavailable([])),
  ])
  const byDay = new Map(samples.map((point) => [new Date(point.at).toISOString().slice(0, 10), point.used]))
  return {
    ...metrics,
    restarts24h: starts?.filter((start) => now - Date.parse(start) < 24 * 60 * 60 * 1000).length ?? null,
    sample,
    history: [...byDay].map(([day, used]) => ({ day, used })),
    daysUntilFull: metrics.disk ? daysUntilFull(samples, metrics.disk.total, now) : null,
  }
}
