// Warning levels of the server metrics on /settings/dashboard and in the
// problem list, and the forecast for the disk.

export type OpsMetric = 'disk' | 'memory' | 'swap' | 'load' | 'restarts'
export type OpsLevel = 'ok' | 'warning' | 'critical'

/** disk, memory, swap: share used; load: 15 min load per core; restarts: in 24 h. */
export const OPS_THRESHOLDS: Record<OpsMetric, { warning: number; critical: number }> = {
  disk: { warning: 0.8, critical: 0.9 },
  memory: { warning: 0.85, critical: 0.95 },
  swap: { warning: 0.5, critical: 0.8 },
  load: { warning: 1.5, critical: 2.5 },
  restarts: { warning: 5, critical: 15 },
}

export function opsLevel(metric: OpsMetric, value: number): OpsLevel {
  const { warning, critical } = OPS_THRESHOLDS[metric]
  if (value >= critical) return 'critical'
  return value >= warning ? 'warning' : 'ok'
}

const DAY_MS = 24 * 60 * 60 * 1000
const FORECAST_WINDOW_DAYS = 14
const FORECAST_MIN_DAYS = 7

const FORECAST_MAX_AGE_DAYS = 2

/** Days until the disk is full at the growth of the last two weeks (least
 *  squares); null with less than a week of history, without growth, or when
 *  the measurements have stopped. */
export function daysUntilFull(samples: readonly { at: number; used: number }[], total: number, now: number): number | null {
  const last = samples.at(-1)
  if (!last || now - last.at > FORECAST_MAX_AGE_DAYS * DAY_MS) return null
  const recent = samples.filter((sample) => sample.at >= last.at - FORECAST_WINDOW_DAYS * DAY_MS)
  if (last.at - recent[0]!.at < FORECAST_MIN_DAYS * DAY_MS) return null
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const meanDay = mean(recent.map((sample) => sample.at / DAY_MS))
  const meanUsed = mean(recent.map((sample) => sample.used))
  let covariance = 0
  let variance = 0
  for (const sample of recent) {
    const offset = sample.at / DAY_MS - meanDay
    covariance += offset * (sample.used - meanUsed)
    variance += offset * offset
  }
  const perDay = covariance / variance
  return perDay > 0 ? Math.max(0, Math.round((total - last.used) / perDay)) : null
}
