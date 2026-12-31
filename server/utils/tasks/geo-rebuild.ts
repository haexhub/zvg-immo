import type { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { readSetting, writeSetting } from '../app-settings-store'
import { isTaskActive } from '../exclusive-task'
import { osmImportedSince } from '../geo-build-progress'

// Nitro loads a task's module before the task registers as active, and there is
// the same gap between the two steps.
let chainRunning = false

/**
 * Builds geo_features and then re-measures the auctions against it, detached.
 * Returns false without starting anything while either step is running: a
 * second start would abort the first and throw its work away.
 *
 * `resume` (boot) only continues a build that a restart cut off. The second
 * step runs either way: it picks up whatever is still open, so an interrupted
 * run simply goes on.
 */
export function startGeoRebuild({ resume = false } = {}): boolean {
  if (chainRunning || isTaskActive('build-geo-features') || isTaskActive('build-auction-geo-metrics')) return false
  chainRunning = true
  void (resume ? runTask('build-geo-features', { payload: { resume: true } }) : runTask('build-geo-features'))
    .then(() => runTask('build-auction-geo-metrics'))
    .catch((err: unknown) => {
      console.error('[geo-rebuild] failed:', (err as Error).message)
    })
    .finally(() => {
      chainRunning = false
    })
  return true
}

const AUTO_REBUILD_KEY = 'geo_features_auto_rebuild_at'

// The import job loads one country after another, the big ones for hours.
const IMPORT_QUIET_MS = 2 * 60 * 60 * 1000

/** Starts a rebuild for OSM data imported since the last one started this way,
 *  once per import: a failing build must not repeat every hour. */
export async function rebuildAfterOsmImport(pool: Pool, now = Date.now()): Promise<boolean> {
  const db = drizzle(pool)
  const last = (await readSetting(pool, AUTO_REBUILD_KEY))?.value
  if (!await osmImportedSince(db, typeof last === 'string' ? last : new Date(0).toISOString())) return false
  if (await osmImportedSince(db, new Date(now - IMPORT_QUIET_MS).toISOString())) return false
  if (!startGeoRebuild()) return false
  await writeSetting(pool, AUTO_REBUILD_KEY, new Date(now).toISOString())
  return true
}
