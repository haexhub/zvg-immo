import { getPool } from '~/server/utils/db'
import {
  MAX_ENRICH_LANES,
  MAX_LLM_CONCURRENCY,
  MAX_LLM_MAX_PER_RUN,
  MAX_REPROCESS_LANES,
  getEnrichLanes,
  getLlmConcurrency,
  getLlmMaxPerRun,
  getReprocessLanes,
  setAutomationSettings,
} from '~/server/utils/app-settings'
import { readEnrichLanes } from '~/server/utils/tasks/enrich-lanes'
import { DEFAULT_REPROCESS_LANES } from '~/server/utils/tasks/reprocess-lanes'
import { readLlmConcurrency, readMaxLlmPerRun } from '~/server/utils/tasks/reprocess-budget'

/** undefined = leave as is, null = back to the env default, else 1..max. */
function optionalBoundedInt(value: unknown, field: string, max: number): number | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max) return value
  throw createError({ statusCode: 400, statusMessage: `${field} muss eine ganze Zahl zwischen 1 und ${max} oder null sein.` })
}

export default defineEventHandler(async (event) => {
  const db = getPool()
  if (!db) throw createError({ statusCode: 503, statusMessage: 'Postgres ist nicht konfiguriert.' })
  const body = await readBody<Record<string, unknown>>(event).catch(() => undefined) ?? {}
  const crawlersEnabled = body.crawlersEnabled
  const llmEnabled = body.llmEnabled
  if (typeof crawlersEnabled !== 'boolean' || typeof llmEnabled !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'crawlersEnabled und llmEnabled müssen boolesch sein.' })
  }
  const llmMaxPerRun = optionalBoundedInt(body.llmMaxPerRun, 'llmMaxPerRun', MAX_LLM_MAX_PER_RUN)
  const llmConcurrency = optionalBoundedInt(body.llmConcurrency, 'llmConcurrency', MAX_LLM_CONCURRENCY)
  const enrichLanes = optionalBoundedInt(body.enrichLanes, 'enrichLanes', MAX_ENRICH_LANES)
  const reprocessLanes = optionalBoundedInt(body.reprocessLanes, 'reprocessLanes', MAX_REPROCESS_LANES)
  await setAutomationSettings(db, { crawlersEnabled, llmEnabled, llmMaxPerRun, llmConcurrency, enrichLanes, reprocessLanes })
  return {
    crawlersEnabled,
    llmEnabled,
    llmMaxPerRun: await getLlmMaxPerRun(db),
    llmConcurrency: await getLlmConcurrency(db),
    llmMaxPerRunDefault: readMaxLlmPerRun(),
    llmConcurrencyDefault: readLlmConcurrency(),
    enrichLanes: await getEnrichLanes(db),
    enrichLanesDefault: readEnrichLanes(),
    reprocessLanes: await getReprocessLanes(db),
    reprocessLanesDefault: DEFAULT_REPROCESS_LANES,
  }
})
