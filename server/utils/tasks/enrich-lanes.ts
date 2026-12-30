import { MAX_ENRICH_LANES, getEnrichLanes } from '~/server/utils/app-settings'
import { getPool } from '~/server/utils/db'

// Each lane holds a crawl result and up to eight auctions with their photos and
// documents in memory, so size this to the host.
const DEFAULT_ENRICH_LANES = 2

/** Env/default number of enrich runs at once (NUXT_ENRICH_LANES). */
export function readEnrichLanes(): number {
  const n = Number(useRuntimeConfig().enrichLanes)
  return Number.isFinite(n) && n >= 1 ? Math.min(MAX_ENRICH_LANES, Math.floor(n)) : DEFAULT_ENRICH_LANES
}

/** The admin-set value (/settings) wins over the env default. */
export async function resolveEnrichLanes(): Promise<number> {
  const db = getPool()
  const stored = db ? await getEnrichLanes(db).catch(() => null) : null
  return stored ?? readEnrichLanes()
}
