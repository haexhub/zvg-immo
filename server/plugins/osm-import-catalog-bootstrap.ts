// Hands the host's OSM import job the list of extracts (see
// ../utils/osm-import-catalog.ts). Postgres is what both sides share.

import { writeSetting } from '../utils/app-settings-store'
import { getPool } from '../utils/db'
import { untilMigrated } from '../utils/exclusive-task'
import { OSM_IMPORT_CATALOG } from '../utils/osm-import-catalog'

export default defineNitroPlugin(() => {
  // db-bootstrap (sorted before this plugin) has registered the migrations.
  void untilMigrated()
    .then(async () => {
      const pool = getPool()
      if (pool) await writeSetting(pool, 'osm_import_catalog', OSM_IMPORT_CATALOG)
    })
    .catch((err: unknown) => {
      console.error('[osm-import-catalog] publish failed:', (err as Error).message)
    })
})
