import type { LlmBatchJobsOverview } from '~/composables/settings/useSettingsTaskOverview'
import type { StatusCounts } from '~/composables/settings/useSettingsStatusOverview'
import type { AppRuntimeStatus, HostOperationsStatus } from '~/server/utils/operations-status'
import { isHostHealthy } from './operations-health'
import { SETTINGS_RUNS, type SettingsRunKey } from './settings-runs'
import { countryStages, type StageSelection } from './settings-status'

export type SettingsProblem =
  | { kind: 'llmStopped' }
  | { kind: 'migration'; message: string | null }
  | { kind: 'host' }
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

export function problemKey(problem: SettingsProblem): string {
  if (problem.kind === 'run') return `run:${problem.run}`
  if (problem.kind === 'hostPaused') return `host:${problem.host}`
  if (problem.kind === 'auctions') return `auctions:${problem.country}:${problem.selection.stage}:${problem.selection.lang ?? ''}`
  return problem.kind
}
