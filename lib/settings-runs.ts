import type { LlmBatchJobsOverview } from '~/composables/settings/useSettingsTaskOverview'

type Summary = Record<string, number | string | null>

interface SettingsRun {
  /** Names the texts in `settings.runs.*`. */
  key: string
  status: Extract<keyof LlmBatchJobsOverview, `${string}Status`>
  /** Set when the run covers all countries at once and can be started here. */
  start?: string
  /** Set when the run is started per country instead. */
  byCountry?: boolean
  progress?: (progress: Summary) => { done: number; total: number }
}

const count = (value: number | string | null | undefined): number => Number(value ?? 0) || 0

/** Every background run whose state the server records. */
export const SETTINGS_RUNS = [
  {
    key: 'enrich',
    status: 'enrichStatus',
    byCountry: true,
    // Listings are crawled region by region first, then archived one by one.
    progress: (p) => (count(p.archivedTotal) > 0
      ? { done: count(p.archivedDone), total: count(p.archivedTotal) }
      : { done: count(p.regionsDone), total: count(p.regionsTotal) }),
  },
  {
    key: 'reprocess',
    status: 'reprocessStatus',
    byCountry: true,
    progress: (p) => ({ done: count(p.processed) + count(p.skipped), total: count(p.candidatesTotal) }),
  },
  {
    key: 'externalEnrichment',
    status: 'externalEnrichmentStatus',
    start: '/api/settings/external-data/enrichment',
    progress: (p) => ({ done: count(p.processed) + count(p.skippedMissingCoordinates), total: count(p.total) }),
  },
  { key: 'euFloodRisk', status: 'euFloodRiskImportStatus', start: '/api/settings/external-data/eu-flood-risk-cache' },
  { key: 'copernicusEffis', status: 'copernicusEffisImportStatus', start: '/api/settings/external-data/copernicus-effis-cache' },
  { key: 'eurostatTourismNuts', status: 'eurostatTourismNutsImportStatus', start: '/api/settings/external-data/eurostat-tourism-nuts-cache' },
  {
    key: 'geoFeatures',
    status: 'geoFeaturesStatus',
    start: '/api/settings/geo-metrics',
    progress: (p) => ({ done: count(p.kindsDone), total: count(p.kindsTotal) }),
  },
  {
    key: 'geoMetrics',
    status: 'geoMetricsStatus',
    progress: (p) => ({ done: count(p.done), total: count(p.total) }),
  },
  { key: 'offloadImages', status: 'offloadImagesStatus' },
] as const satisfies readonly SettingsRun[]

export type SettingsRunKey = typeof SETTINGS_RUNS[number]['key']

/** Null while the run has not reported how much there is to do. */
export function runProgress(run: SettingsRun, progress: Summary | null | undefined): { done: number; total: number; percent: number } | null {
  if (!run.progress || !progress) return null
  const { done, total } = run.progress(progress)
  if (total <= 0) return null
  return { done, total, percent: Math.min(100, Math.round((done / total) * 100)) }
}
