interface ActiveTask {
  controller: AbortController
  promise: Promise<unknown>
  /** The run this one waits for: still active or waiting itself. */
  previous: ActiveTask | undefined
}

const activeTasks = new Map<string, ActiveTask>()
// Scheduled and boot-time runs come through Nitro's runTask, not HTTP, so the
// request hook in server/plugins/db-bootstrap.ts that holds requests until
// migrations finish never sees them. That plugin registers its migration
// promise here instead, and every run waits on it before touching the DB.
let migrationsReady: Promise<unknown> = Promise.resolve()

export function holdTasksUntilMigrated(migrations: Promise<unknown>): void {
  migrationsReady = migrations
}

/** Settles once a run may touch the database. */
export function untilMigrated(): Promise<unknown> {
  return migrationsReady
}

export function migrationFailure(task: string, cause: unknown): Error {
  return new Error(`${task} übersprungen: Datenbank-Migration fehlgeschlagen`, { cause })
}

export class TaskSupersededError extends Error {
  constructor(task: string) {
    super(`${task} wurde durch einen neueren Lauf beendet`)
    this.name = 'TaskSupersededError'
  }
}

/**
 * Exactly one active run per task name. A newer invocation aborts every run
 * ahead of it, waits for their cooperative cleanup, and only then starts, so a
 * burst of clicks runs only the latest.
 *
 * With `queue`, a newer invocation instead waits for the runs ahead of it
 * without aborting them: for invocations that each carry their own scope
 * (enrich, whose aborted run would also lose hours of crawl work, and the
 * follow-up runs of a country's enrich). A later non-queued one aborts it.
 */
export async function runExclusiveTask<T>(
  task: string,
  operation: (signal: AbortSignal) => Promise<T>,
  options: { queue?: boolean } = {},
): Promise<T> {
  const previous = activeTasks.get(task)
  if (!options.queue) {
    for (let run = previous; run; run = run.previous) run.controller.abort(new TaskSupersededError(task))
  }

  const controller = new AbortController()
  let promise!: Promise<T>
  promise = (async () => {
    await previous?.promise.catch(() => undefined)
    try {
      await migrationsReady
    } catch (err) {
      throw migrationFailure(task, err)
    }
    throwIfTaskAborted(controller.signal)
    const result = await operation(controller.signal)
    // An operation can observe the abort and still return normally (or ignore
    // the signal entirely). Re-check here so a superseded run never reports
    // success for work a newer run has already taken over.
    throwIfTaskAborted(controller.signal)
    return result
  })()

  const entry: ActiveTask = { controller, promise, previous }
  activeTasks.set(task, entry)
  try {
    return await promise
  } finally {
    // A settled run no longer needs the ones it waited for.
    entry.previous = undefined
    if (activeTasks.get(task)?.promise === promise) activeTasks.delete(task)
  }
}

/**
 * Whether a run of `task` is in flight. Scheduled/boot triggers check this
 * right before runExclusiveTask (no await in between) so they skip instead of
 * superseding a manual run: a manual run started via a direct task entry point
 * is invisible to Nitro's own same-name dedupe.
 */
export function isTaskActive(task: string): boolean {
  return activeTasks.has(task)
}

export function throwIfTaskAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return
  throw signal.reason instanceof Error ? signal.reason : new Error('Task abgebrochen')
}
