import { setTimeout as sleep } from 'node:timers/promises'
import { TaskSupersededError } from '~/server/utils/exclusive-task'
import { logTaskMemory } from '~/server/utils/memory-diagnostics'
import { createScopedQueue } from '~/server/utils/scoped-queue'
import { createSharedRunStatus } from '~/server/utils/shared-run-status'
import { isAutomaticLlmEnabled } from '~/server/utils/automatic-task-gate'
import type { ReprocessOptions, ReprocessResult } from './reprocess-input'
import { runReprocess } from './reprocess-run'
import { isPlainScheduledRun, runLockedRetrySlice } from './reprocess-locked-slice'
import { addReprocessRun, pendingReprocessRuns, trackedOptions, type RunRecord } from './reprocess-resume'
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
 * A run is stored until it ends; a resumed one, or a caller that has stored it
 * already, passes its `record`.
 */
export async function runReprocessTask(
  options: ReprocessOptions = {},
  run: { queue?: boolean, record?: RunRecord, delayMs?: number } = {},
): Promise<{ result: ReprocessResult } | Record<string, never>> {
  // A run passed with its record was accepted before: no gates for it.
  if (!run.record && options.trigger !== 'manual' && !await isAutomaticLlmEnabled()) {
    console.log('[reprocess] automatic LLM processing disabled — skipping scheduled/boot run')
    return {}
  }
  if (!run.record && options.trigger !== 'manual' && queue.isActive()) {
    console.log('[reprocess] a run is already active — skipping scheduled/boot run')
    return {}
  }
  const scope = lockScope(options)
  // Stored before it waits: a restart must not lose a queued run.
  const pending = run.record ? Promise.resolve(run.record) : addReprocessRun(options)
  // No await up to queue.run: registered right away, so isActive() sees it.
  const done = queue.run(scope, async (signal) => {
    // Waited out inside the queue: the run keeps its place meanwhile.
    if (run.delayMs) await sleep(run.delayMs, undefined, { signal })
    const record = await pending
    const tracked = await trackedOptions(options, record)
    const status = await startRunStatus()
    const label = `reprocess[${scope?.join('+') ?? 'all'}]`
    logTaskMemory(label, 'start')
    try {
      // Before the long full-backlog pass: that one can run for an hour and is
      // cut short by a restart or a rate limit, which would starve the slice.
      // Not in a resumed run: it would pay for another batch after every restart.
      const slice = isPlainScheduledRun(options) && !tracked.attemptedBefore
        ? await runLockedRetrySlice(signal, status.progress)
        : null
      const fullPass = await runReprocess(tracked, signal, status.progress)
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
    const record = await pending
    // Another store's entry is its caller's to remove.
    if (record.store === pendingReprocessRuns) await pendingReprocessRuns.remove(record.entry.id)
  }
}

/** Queues the runs a restart cut off, in the order they were requested. */
export async function resumeReprocessRuns(delayMs = 0): Promise<void> {
  // Read first: between claiming and queueing, a newer run could not abort them.
  const automatic = await isAutomaticLlmEnabled()
  let runs = await pendingReprocessRuns.takeInterrupted()
  if (!automatic) {
    const skipped = runs.filter((run) => run.options.trigger !== 'manual')
    await Promise.all(skipped.map((run) => pendingReprocessRuns.remove(run.id)))
    runs = runs.filter((run) => !skipped.includes(run))
  }
  if (runs.length > 0) console.log(`[reprocess] resuming ${runs.length} interrupted run(s)`)
  await Promise.all(runs.map((entry) => runReprocessTask(
    entry.options,
    { queue: true, record: { entry, store: pendingReprocessRuns }, delayMs },
  ).catch((err: unknown) => {
    console.error('[reprocess] resumed run failed:', (err as Error).message)
  })))
}
