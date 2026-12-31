import type { LlmBatchJobsOverview } from '~/composables/settings/useSettingsTaskOverview'
import type { StatusCounts } from '~/composables/settings/useSettingsStatusOverview'
import type { AppRuntimeStatus, HostOperationsStatus } from '~/server/utils/operations-status'
import type { ServerFigures } from '~/server/utils/dashboard-server'
import { isHostHealthy } from './operations-health'
import { opsLevel, type OpsLevel, type OpsMetric } from './ops-thresholds'
import { SETTINGS_RUNS, type SettingsRunKey } from './settings-runs'
import { countryStages, type StageSelection } from './settings-status'

export type SettingsProblem =
  | { kind: 'llmStopped' }
  | { kind: 'migration'; message: string | null }
  | { kind: 'host' }
  | { kind: 'resource'; metric: OpsMetric; level: Exclude<OpsLevel, 'ok'>; value: number }
  | { kind: 'run'; run: SettingsRunKey; message: string }
  | { kind: 'llmFailing'; message: string }
  | { kind: 'hostPaused'; host: string; until: number }
  | { kind: 'messages'; count: number }
  | { kind: 'auctions'; country: string; selection: StageSelection; count: number }

/** A source that is not loaded yet, or could not be loaded, is null: the
 *  caller has to say so, because null never means "no problem". */
export interface ProblemSources {
  llmStopped: boolean | null
  operations: { app: AppRuntimeStatus; host: HostOperationsStatus } | null
  runs: LlmBatchJobsOverview | null
  outbound: { failedRecently: number } | null
  hostPauses: { host: string; until: number }[] | null
  server: ServerFigures | null
  countries: { codes: string[]; counts: (country: string, selection: StageSelection) => StatusCounts } | null
}

/** Everything that needs attention: what stops the whole service first, failed auctions last, largest group first. */
export function collectProblems(sources: ProblemSources, now = Date.now()): SettingsProblem[] {
  const problems: SettingsProblem[] = []
  if (sources.operations?.app.migration.status === 'failed') {
    problems.push({ kind: 'migration', message: sources.operations.app.migration.error })
  }
  // The host reporter is optional; only a report that exists can turn bad.
  if (sources.operations?.host.available && !isHostHealthy(sources.operations.host, now)) problems.push({ kind: 'host' })
  if (sources.server) {
    for (const [metric, value] of Object.entries(serverValues(sources.server)) as [OpsMetric, number | null][]) {
      if (value == null) continue
      const level = opsLevel(metric, value)
      if (level !== 'ok') problems.push({ kind: 'resource', metric, level, value })
    }
  }
  if (sources.llmStopped) problems.push({ kind: 'llmStopped' })
  for (const run of SETTINGS_RUNS) {
    const status = sources.runs?.[run.status]
    if (status && status.status !== 'running' && status.lastError) {
      problems.push({ kind: 'run', run: run.key, message: status.lastError })
    }
  }
  // A rejected key ends the run normally, so it never counts as a failed run.
  const extraction = sources.runs?.reprocessStatus
  const llmErrors = Number(extraction?.lastResult?.llmErrors ?? 0)
  if (extraction?.status !== 'running' && !extraction?.lastError && extraction?.lastLlmError
    && llmErrors > 0 && llmErrors >= Number(extraction.lastResult?.llmCalls ?? 0)) {
    problems.push({ kind: 'llmFailing', message: extraction.lastLlmError })
  }
  for (const { host, until } of sources.hostPauses ?? []) {
    if (until > now) problems.push({ kind: 'hostPaused', host, until })
  }
  if (sources.outbound && sources.outbound.failedRecently > 0) problems.push({ kind: 'messages', count: sources.outbound.failedRecently })
  const { codes, counts } = sources.countries ?? { codes: [], counts: undefined }
  const auctions = codes.flatMap((country) => countryStages(country)
    .map((selection) => ({ kind: 'auctions' as const, country, selection, count: counts!(country, selection).error }))
    .filter((problem) => problem.count > 0))
  return [...problems, ...auctions.sort((a, b) => b.count - a.count)]
}

/** The server figures in the units the thresholds are given in. */
export function serverValues(server: Pick<ServerFigures, 'disk' | 'memory' | 'swap' | 'load' | 'restarts24h'>): Record<OpsMetric, number | null> {
  // A total of 0 is a reading too (a host without swap): nothing of it is used.
  const share = (part: { total: number; used: number } | null) => (part ? (part.total > 0 ? part.used / part.total : 0) : null)
  return {
    disk: share(server.disk),
    memory: share(server.memory),
    swap: share(server.swap),
    load: server.load ? server.load.load15 / server.load.cores : null,
    restarts: server.restarts24h,
  }
}

/** Whether some server figure could not be read, so "no problem" would be a guess. */
export function serverIncomplete(server: Pick<ServerFigures, 'disk' | 'memory' | 'swap' | 'load' | 'restarts24h'>): boolean {
  return Object.values(serverValues(server)).includes(null)
}

export function problemKey(problem: SettingsProblem): string {
  if (problem.kind === 'resource') return `resource:${problem.metric}`
  if (problem.kind === 'run') return `run:${problem.run}`
  if (problem.kind === 'hostPaused') return `host:${problem.host}`
  if (problem.kind === 'auctions') return `auctions:${problem.country}:${problem.selection.stage}:${problem.selection.lang ?? ''}`
  return problem.kind
}
