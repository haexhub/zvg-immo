import type { SettingsRunKey } from './settings-runs'

export interface ExternalDataSource {
  id: string
  label: string
  sourceUrl: string
  licenseNote: string
  isConfigured: boolean
  fields: {
    key: string
    type: 'url' | 'path' | 'number'
    envVar: string
    required: boolean
    storedValue: string | number | null
    effectiveValue: string | number
  }[]
}

export interface ExternalDataCoverage {
  id: string
  total: number
  covered: number
  byCountry: { country: string; total: number; covered: number }[]
  lastSuccessAt: string | null
}

/** Sources backed by a cache file whose import is a background run. */
export const SOURCE_IMPORT_RUNS: Partial<Record<string, SettingsRunKey>> = {
  'eu-flood-risk-areas': 'euFloodRisk',
  'copernicus-effis': 'copernicusEffis',
  'eurostat-regional-tourism-nights': 'eurostatTourismNuts',
}

/** Its source file is a manual download, so the import needs a path, answers
 *  with its result and has no schedule of its own. */
export const CSV_IMPORT_SOURCE = 'fr-dvf-geolocated'

export function coveragePercent({ covered, total }: { covered: number; total: number }): number {
  return total > 0 ? Math.min(100, Math.round((covered / total) * 100)) : 0
}
