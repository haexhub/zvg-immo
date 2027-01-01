// Persistent switches for background work only. This deliberately differs
// from llm-kill-switch: admins can pause automatic work, then still run one
// selected auction without a cron job competing for the same resources.

import { getPool } from '~/server/utils/db'
import {
  DEFAULT_AUTOMATIC_CRAWLING_ENABLED,
  DEFAULT_AUTOMATIC_LLM_ENABLED,
  getAutomaticCrawlingEnabled,
  getAutomaticLlmEnabled,
  getEnrichLanes,
  getLlmConcurrency,
  getLlmMaxPerRun,
  getReprocessLanes,
} from '~/server/utils/app-settings'
import { readEnrichLanes } from '~/server/utils/tasks/enrich-lanes'
import { DEFAULT_REPROCESS_LANES } from '~/server/utils/tasks/reprocess-lanes'
import { readLlmConcurrency, readMaxLlmPerRun } from '~/server/utils/tasks/reprocess-budget'

export default defineEventHandler(async () => {
  // The numbers are the admin-set values (null = none stored); the `*Default`
  // fields are what applies then (env or built-in).
  const defaults = {
    llmMaxPerRunDefault: readMaxLlmPerRun(),
    llmConcurrencyDefault: readLlmConcurrency(),
    enrichLanesDefault: readEnrichLanes(),
    reprocessLanesDefault: DEFAULT_REPROCESS_LANES,
  }
  const db = getPool()
  if (!db) {
    return {
      crawlersEnabled: DEFAULT_AUTOMATIC_CRAWLING_ENABLED,
      llmEnabled: DEFAULT_AUTOMATIC_LLM_ENABLED,
      llmMaxPerRun: null,
      llmConcurrency: null,
      enrichLanes: null,
      reprocessLanes: null,
      ...defaults,
    }
  }
  const [crawlersEnabled, llmEnabled, llmMaxPerRun, llmConcurrency, enrichLanes, reprocessLanes] = await Promise.all([
    getAutomaticCrawlingEnabled(db),
    getAutomaticLlmEnabled(db),
    getLlmMaxPerRun(db),
    getLlmConcurrency(db),
    getEnrichLanes(db),
    getReprocessLanes(db),
  ])
  return { crawlersEnabled, llmEnabled, llmMaxPerRun, llmConcurrency, enrichLanes, reprocessLanes, ...defaults }
})
