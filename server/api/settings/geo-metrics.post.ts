// Starts the geo_features rebuild from /settings. Nitro's own task-run route
// isn't exposed in production; the cron only rebuilds after an OSM import
// (geo-rebuild-check).
//
// Detached, not awaited: the build scans the full osm_local_elements table and
// runs far longer than the reverse proxy keeps a request open. Progress and
// errors come from the tracked task status (GET /api/settings/llm-batch-jobs).

import { startGeoRebuild } from '~/server/utils/tasks/geo-rebuild'

export interface GeoMetricsRebuildResult {
  /** False when a rebuild is already running; it goes on undisturbed. */
  started: boolean
}

export default defineEventHandler((): GeoMetricsRebuildResult => ({ started: startGeoRebuild() }))
