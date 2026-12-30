// The one task_run_status entry of a task whose runs share the time: it starts
// with the first run, adds up their progress and ends with the last.

import { recordTaskRunEnd, recordTaskRunProgress, recordTaskRunStart, type TaskRunSummary, type TrackedTask } from './task-runs'

export type RunOutcome =
  | { result: TaskRunSummary; warning?: string | null; llmError?: string | null }
  // superseded: a newer run took over its countries, which is no failure.
  | { error: string; superseded?: boolean; result?: TaskRunSummary; warning?: string | null }

export type ReportRunProgress = (
  progress: TaskRunSummary,
  extra: { progressByCountry: Record<string, TaskRunSummary>; lastLlmError?: string; flush?: boolean },
) => unknown

/** The runs since the status last went idle. */
interface Batch {
  open: number
  progress: Map<symbol, TaskRunSummary>
  progressByCountry: Record<string, TaskRunSummary>
  outcomes: RunOutcome[]
  started: Promise<void>
}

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

function combine(outcomes: RunOutcome[]): RunOutcome {
  // Alone it stays visible until the newer run starts; next to others it would outlast that.
  const errors = outcomes.flatMap((o) => 'error' in o && (outcomes.length === 1 || !o.superseded) ? [o.error] : [])
  const done = outcomes.flatMap((o) => 'error' in o ? [] : [o])
  const llmError = done.flatMap((o) => o.llmError || []).join('; ')
  const finished = {
    result: sum(done.map((o) => o.result)),
    warning: done.flatMap((o) => o.warning || []).join('; ') || undefined,
    ...(llmError ? { llmError } : {}),
  }
  if (errors.length === 0) return finished
  // A failed run must not hide what the other one did.
  return { error: errors.join('; '), ...(done.length > 0 ? finished : {}) }
}

/** Returns the start function for one task's runs. */
export function createSharedRunStatus(task: TrackedTask) {
  let current: Batch | null = null

  return async function startRun(): Promise<{
    progress: ReportRunProgress
    end: (outcome: RunOutcome) => Promise<void>
  }> {
    const batch: Batch = current ??= {
      open: 0,
      progress: new Map(),
      progressByCountry: {},
      outcomes: [],
      started: recordTaskRunStart(task),
    }
    batch.open++
    const lane = Symbol(task)
    await batch.started
    return {
      progress(progress, { progressByCountry, ...extra }) {
        batch.progress.set(lane, progress)
        // All countries of the batch: the throttle may drop either run's call.
        Object.assign(batch.progressByCountry, progressByCountry)
        return recordTaskRunProgress(task, sum(batch.progress.values()), {
          progressByCountry: batch.progressByCountry,
          ...(extra.lastLlmError !== undefined ? { lastLlmError: extra.lastLlmError } : {}),
          ...(extra.flush ? { flush: true } : {}),
        })
      },
      async end(outcome) {
        batch.outcomes.push(outcome)
        batch.progress.delete(lane)
        if (--batch.open > 0) return
        current = null
        await recordTaskRunEnd(task, combine(batch.outcomes))
      },
    }
  }
}
