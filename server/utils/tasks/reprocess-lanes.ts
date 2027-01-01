import { getReprocessLanes } from '~/server/utils/app-settings'
import { getPool } from '~/server/utils/db'

// A run holds little besides its candidate chunk, and the LLM calls of all runs
// share one limit (llmConcurrency), so this may exceed the number of countries.
export const DEFAULT_REPROCESS_LANES = 2

/** Reprocess runs at once: the admin-set value (/settings), else the default. */
export async function resolveReprocessLanes(): Promise<number> {
  const db = getPool()
  const stored = db ? await getReprocessLanes(db).catch(() => null) : null
  return stored ?? DEFAULT_REPROCESS_LANES
}
