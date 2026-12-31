import type { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { isTaskActive } from '../exclusive-task'
import { newestOsmImport, osmImportRunning, readCoveredOsmImport } from '../geo-build-progress'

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

// The import job loads one country after another, the big ones for hours.
const IMPORT_QUIET_MS = 2 * 60 * 60 * 1000

/** Starts a rebuild for OSM data no build has covered yet, once the import job
 *  is done. A build covers it when it starts, so a failing one does not repeat
 *  every hour. */
export async function rebuildAfterOsmImport(pool: Pool, now = Date.now()): Promise<boolean> {
  const db = drizzle(pool)
  const newest = await newestOsmImport(db)
  if (newest === null || newest <= await readCoveredOsmImport(db)) return false
  if (now - newest < IMPORT_QUIET_MS) return false
  if (await osmImportRunning(db)) {
    // A killed import job can leave its table behind, so say what is in the way.
    console.log('[geo-rebuild-check] waiting: an osm_local_elements_staging_* table exists')
    return false
  }
  return startGeoRebuild()
}
