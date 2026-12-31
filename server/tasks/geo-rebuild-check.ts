import { getPool } from '../utils/db'
import { rebuildAfterOsmImport } from '../utils/tasks/geo-rebuild'

export default defineTask({
  meta: {
    name: 'geo-rebuild-check',
    description: 'Rebuild geo_features once an OSM import has brought new data.',
  },
  async run() {
    const pool = getPool()
    if (!pool) return { result: { skipped: true } }
    const started = await rebuildAfterOsmImport(pool)
    if (started) console.log('[geo-rebuild-check] new OSM data, rebuild started')
    return { result: { started } }
  },
})
