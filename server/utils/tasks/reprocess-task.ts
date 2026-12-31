import { TaskSupersededError } from '~/server/utils/exclusive-task'
import { logTaskMemory } from '~/server/utils/memory-diagnostics'
import { createScopedQueue } from '~/server/utils/scoped-queue'
import { createSharedRunStatus } from '~/server/utils/shared-run-status'
import { isAutomaticLlmEnabled } from '~/server/utils/automatic-task-gate'
import type { ReprocessOptions, ReprocessResult } from './reprocess-input'
import { runReprocess } from './reprocess-run'
import { isPlainScheduledRun, runLockedRetrySlice } from './reprocess-locked-slice'
import { pendingReprocessRuns, type PendingReprocessRun } from './reprocess-resume'
import { resolveEnrichLanes } from './enrich-lanes'
import { lockScope } from './run-scope'

// Runs for different countries share the time, up to the same limit as enrich.
const queue = createScopedQueue('reprocess', resolveEnrichLanes)
const startRunStatus = createSharedRunStatus('reprocess')

/** Whether a reprocess run is open, running or waiting. */
export const isReprocessActive = queue.isActive

/**
 * Runs reprocessing with durable task status, the run queue, and the scheduled
 * locked-auction retry slice. The task facade keeps only Nitro's public entry
 * point; orchestration stays with the other reprocess modules. A newer run
 * aborts the runs that share a country with it, unless it asks to `queue`.
 * A manual run is stored until it ends, unless its caller has `stored` it.
 */
export async function runReprocessTask(
  options: ReprocessOptions = {},
  run: { queue?: boolean, stored?: boolean, resumed?: PendingReprocessRun } = {},
): Promise<{ result: ReprocessResult } | Record<string, never>> {
  if (options.trigger !== 'manual' && !await isAutomaticLlmEnabled()) {
    console.log('[reprocess] automatic LLM processing disabled — skipping scheduled/boot run')
    return {}
  }
  if (options.trigger !== 'manual' && queue.isActive()) {
    console.log('[reprocess] a run is already active — skipping scheduled/boot run')
    return {}
  }
  const scope = lockScope(options)
  // Stored before it waits: a restart must not lose a queued run.
  const pending = run.resumed
    ? Promise.resolve(run.resumed)
    : options.trigger === 'manual' && !run.stored ? pendingReprocessRuns.add({ options }) : null
  // No await up to queue.run: registered right away, so isActive() sees it.
  const done = queue.run(scope, async (signal) => {
    const status = await startRunStatus()
    const label = `reprocess[${scope?.join('+') ?? 'all'}]`
    logTaskMemory(label, 'start')
    try {
      // Before the long full-backlog pass: that one can run for an hour and is
      // cut short by a restart or a rate limit, which would starve the slice.
      const slice = isPlainScheduledRun(options) ? await runLockedRetrySlice(signal, status.progress) : null
      const fullPass = await runReprocess(options, signal, status.progress)
      const result = slice
        ? {
            ...fullPass,
            candidates: slice.candidates + fullPass.candidates,
            processed: slice.processed + fullPass.processed,
            skipped: slice.skipped + fullPass.skipped,
            llmCalls: slice.llmCalls + fullPass.llmCalls,
            llmErrors: slice.llmErrors + fullPass.llmErrors,
            rulesFalsified: slice.rulesFalsified + fullPass.rulesFalsified,
            durationMs: slice.durationMs + fullPass.durationMs,
            ...(slice.warning || fullPass.warning
              ? { warning: [slice.warning, fullPass.warning].filter(Boolean).join(' ') }
              : {}),
            ...(slice.lastLlmError || fullPass.lastLlmError
              ? { lastLlmError: fullPass.lastLlmError ?? slice.lastLlmError }
              : {}),
          }
        : fullPass
      const { warning, lastLlmError, ...summary } = result
      await status.end({ result: summary, warning, llmError: lastLlmError })
      return { result }
    } catch (err) {
      await status.end({ error: (err as Error).message, superseded: err instanceof TaskSupersededError })
      throw err
    } finally {
      logTaskMemory(label, 'end')
    }
  }, { supersede: !run.queue })
  try {
    return await done
  } finally {
    const entry = await pending
    if (entry) await pendingReprocessRuns.remove(entry.id)
  }
}

/** Queues the manual runs a restart cut off, in the order they were requested. */
export async function resumeReprocessRuns(): Promise<void> {
  if (await pendingReprocessRuns.countBoot() === null) return
  const runs = await pendingReprocessRuns.takeInterrupted()
  if (runs.length > 0) console.log(`[reprocess] resuming ${runs.length} interrupted run(s)`)
  await Promise.all(runs.map((resumed) => runReprocessTask(
    { ...resumed.options, attemptedBefore: resumed.startedAt },
    { queue: true, resumed },
  ).catch((err: unknown) => {
    console.error('[reprocess] resumed run failed:', (err as Error).message)
  })))
}
