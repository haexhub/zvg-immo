import { isTaskActive } from '../exclusive-task'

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
