// Number formats shared by the dashboard and the problem list.

import type { OpsMetric } from './ops-thresholds'

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number, locale: string): string {
  const exponent = bytes > 0 ? Math.min(UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0
  return `${(bytes / 1024 ** exponent).toLocaleString(locale, { maximumFractionDigits: exponent > 2 ? 1 : 0 })} ${UNITS[exponent]}`
}

export function formatPercent(share: number, locale: string): string {
  return share.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 0 })
}

export function formatMetric(metric: OpsMetric, value: number, locale: string): string {
  if (metric === 'restarts') return value.toLocaleString(locale)
  if (metric === 'load') return value.toLocaleString(locale, { maximumFractionDigits: 1 })
  return formatPercent(value, locale)
}
