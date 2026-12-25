import type { HostOperationsStatus } from '~/server/utils/operations-status'

const HOST_REPORT_MAX_AGE_MS = 5 * 60 * 1000

export function isHostReportStale(reportedAt: string | null, now = Date.now()): boolean {
  return !reportedAt || now - new Date(reportedAt).getTime() > HOST_REPORT_MAX_AGE_MS
}

export function isHostHealthy(host: HostOperationsStatus | undefined, now = Date.now()): boolean {
  return !!host?.available
    && !isHostReportStale(host.reportedAt, now)
    && host.app?.activeState === 'active'
    && host.app.recentRestartCount < 3
}
