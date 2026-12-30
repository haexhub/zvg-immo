// The one task_run_status entry of `enrich` for runs that share the time: it
// starts with the first run, adds up their progress and ends with the last.

import { recordTaskRunEnd, recordTaskRunProgress, recordTaskRunStart, type TaskRunSummary } from './task-runs'

export type EnrichRunOutcome =
  | { result: TaskRunSummary; warning?: string | null }
  | { error: string; result?: TaskRunSummary; warning?: string | null }

export type ReportEnrichProgress = (
  progress: TaskRunSummary,
  extra: { progressByCountry: Record<string, TaskRunSummary>; flush?: boolean },
) => unknown

/** The runs since the status last went idle. */
interface Batch {
  open: number
  progress: Map<symbol, TaskRunSummary>
  progressByCountry: Record<string, TaskRunSummary>
  outcomes: EnrichRunOutcome[]
  started: Promise<void>
}

let current: Batch | null = null

/** Adds up key by key; runs share the time, so durations do not add. */
function sum(summaries: Iterable<TaskRunSummary>): TaskRunSummary {
  const out: TaskRunSummary = {}
  for (const summary of summaries) {
    for (const [key, value] of Object.entries(summary)) {
      out[key] = key === 'durationMs' ? Math.max(out[key] ?? 0, value) : (out[key] ?? 0) + value
    }
  }
  return out
}

function combine(outcomes: EnrichRunOutcome[]): EnrichRunOutcome {
  const errors = outcomes.flatMap((o) => 'error' in o ? [o.error] : [])
  const done = outcomes.flatMap((o) => 'error' in o ? [] : [o])
  const finished = {
    result: sum(done.map((o) => o.result)),
    warning: done.flatMap((o) => o.warning || []).join('; ') || undefined,
  }
  if (errors.length === 0) return finished
  // A failed run must not hide what the other one did.
  return { error: errors.join('; '), ...(done.length > 0 ? finished : {}) }
}

export async function startEnrichRunStatus(): Promise<{
  progress: ReportEnrichProgress
  end: (outcome: EnrichRunOutcome) => Promise<void>
}> {
  const batch: Batch = current ??= {
    open: 0,
    progress: new Map(),
    progressByCountry: {},
    outcomes: [],
    started: recordTaskRunStart('enrich'),
  }
  batch.open++
  const lane = Symbol('enrich-run')
  await batch.started
  return {
    progress(progress, { progressByCountry, flush }) {
      batch.progress.set(lane, progress)
      // All countries of the batch: the throttle may drop either run's call.
      Object.assign(batch.progressByCountry, progressByCountry)
      return recordTaskRunProgress('enrich', sum(batch.progress.values()), {
        progressByCountry: batch.progressByCountry,
        ...(flush ? { flush } : {}),
      })
    },
    async end(outcome) {
      batch.outcomes.push(outcome)
      batch.progress.delete(lane)
      if (--batch.open > 0) return
      current = null
      await recordTaskRunEnd('enrich', combine(batch.outcomes))
    },
  }
}
