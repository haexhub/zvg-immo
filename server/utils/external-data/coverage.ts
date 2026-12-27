import type { Pool, QueryConfig } from 'pg'
import { withStatementTimeout } from '../db'

// Which of configurableExternalDataSources()'s sources have a real presence
// check below. The other EXTERNAL_DATA_SOURCES entries are discovery/
// documentation only (sources.ts) or lack an adapter, so "coverage" isn't a
// meaningful concept for them.
export const COVERAGE_SOURCE_IDS = [
  'cams-air-quality',
  'open-meteo-climate-normals',
  'eea-environmental-noise-directive',
  'eu-flood-risk-areas',
  'copernicus-effis',
  'fr-dvf-geolocated',
] as const

export type CoverageSourceId = typeof COVERAGE_SOURCE_IDS[number]

export interface ExternalDataCoverageCountryRow {
  country: string
  total: number
  covered: number
}

export interface ExternalDataSourceCoverage {
  id: CoverageSourceId
  /** Sum of `byCountry[].total` — geocoded auctions across every country with at least one. */
  total: number
  covered: number
  byCountry: ExternalDataCoverageCountryRow[]
  /** Most recent `checkedAt` this source actually succeeded at, across every
   *  auction — null when never tracked or never succeeded. A transient
   *  fetch failure keeps the previous run's value (external-enrichment.ts's
   *  mergeLocationContextWithPrevious), so unlike `covered` this only stalls
   *  when the source has stopped succeeding for every auction, surfacing a
   *  dead provider that a stable coverage percentage would otherwise hide. */
  lastSuccessAt: string | null
}

// One row per country, geocoded_total plus one covered-count column per
// source in COVERAGE_SOURCE_IDS (column name = source id with '-' -> '_').
// A single query grouped by country avoids six-way N+1 scans over
// location_enrichment. lastSuccessAt columns are only meaningful for the
// three sources subject to that transient-failure merge above — hazards and
// market comparison already fall back to their previous whole value on
// failure (external-enrichment.ts), so they're never tracked here.
//
// An enrichment is a JSON document of many kilobytes that Postgres stores
// compressed and unpacks again for every `le.enrichment->…`. jsonb_to_record
// takes all needed parts out in a single pass; one access per column ran into
// the query timeout on production.
const COVERAGE_QUERY = `
  SELECT
    a.country,
    count(*) FILTER (WHERE geo.coded) AS geocoded_total,
    count(*) FILTER (WHERE geo.coded AND nullif(env."airQuality", 'null'::jsonb) IS NOT NULL) AS cams_air_quality,
    max(env."airQuality"->>'checkedAt') AS cams_air_quality_last_success_at,
    count(*) FILTER (WHERE geo.coded AND env."climateNormals" IS NOT NULL) AS open_meteo_climate_normals,
    max(env."climateNormals"->>'checkedAt') AS open_meteo_climate_normals_last_success_at,
    count(*) FILTER (WHERE geo.coded AND jsonb_array_length(coalesce(env."reportedNoise", '[]'::jsonb)) > 0) AS eea_environmental_noise_directive,
    max((SELECT max(n->>'checkedAt') FROM jsonb_array_elements(coalesce(env."reportedNoise", '[]'::jsonb)) n)) AS eea_environmental_noise_directive_last_success_at,
    count(*) FILTER (WHERE geo.coded AND e.hazards @> '[{"hazard":"flood"}]') AS eu_flood_risk_areas,
    count(*) FILTER (WHERE geo.coded AND e.hazards @> '[{"hazard":"wildfire"}]') AS copernicus_effis,
    count(*) FILTER (WHERE geo.coded AND e."marketComparison"->'sources' @> '[{"id":"fr-dvf-geolocated"}]') AS fr_dvf_geolocated
  FROM auctions a
  CROSS JOIN LATERAL (SELECT a.lat IS NOT NULL AND a.lng IS NOT NULL AS coded) geo
  LEFT JOIN location_enrichment le ON le.platform = a.platform AND le.external_id = a.external_id
  LEFT JOIN LATERAL jsonb_to_record(le.enrichment) AS e("locationContext" jsonb, hazards jsonb, "marketComparison" jsonb) ON true
  LEFT JOIN LATERAL jsonb_to_record(e."locationContext"->'environment') AS env("airQuality" jsonb, "climateNormals" jsonb, "reportedNoise" jsonb) ON true
  GROUP BY a.country
`

// Still a full pass over all enrichments, so it gets more time than a request
// query (see getPool in db.ts). Postgres has to give up first: the client
// timeout only stops waiting and would leave the scan running.
const COVERAGE_STATEMENT_TIMEOUT_MS = 2 * 60 * 1000
const COVERAGE_QUERY_TIMEOUT_MS = COVERAGE_STATEMENT_TIMEOUT_MS + 5_000

const COVERAGE_COLUMN_BY_SOURCE_ID: Record<CoverageSourceId, string> = {
  'cams-air-quality': 'cams_air_quality',
  'open-meteo-climate-normals': 'open_meteo_climate_normals',
  'eea-environmental-noise-directive': 'eea_environmental_noise_directive',
  'eu-flood-risk-areas': 'eu_flood_risk_areas',
  'copernicus-effis': 'copernicus_effis',
  'fr-dvf-geolocated': 'fr_dvf_geolocated',
}

const LAST_SUCCESS_COLUMN_BY_SOURCE_ID: Partial<Record<CoverageSourceId, string>> = {
  'cams-air-quality': 'cams_air_quality_last_success_at',
  'open-meteo-climate-normals': 'open_meteo_climate_normals_last_success_at',
  'eea-environmental-noise-directive': 'eea_environmental_noise_directive_last_success_at',
}

type CoverageRow = { country: string; geocoded_total: string } & Record<string, string | null>

export async function computeExternalDataCoverage(db: Pool): Promise<ExternalDataSourceCoverage[]> {
  const { rows } = await withStatementTimeout(db, COVERAGE_STATEMENT_TIMEOUT_MS, (client) => client.query<CoverageRow>({
    text: COVERAGE_QUERY,
    query_timeout: COVERAGE_QUERY_TIMEOUT_MS,
  } as QueryConfig))

  const bySource = new Map<CoverageSourceId, ExternalDataSourceCoverage>(
    COVERAGE_SOURCE_IDS.map((id) => [id, { id, total: 0, covered: 0, byCountry: [], lastSuccessAt: null }]),
  )

  for (const row of rows) {
    const total = Number(row.geocoded_total)
    // Nothing to show for a country with no geocoded auctions at all.
    if (total === 0) continue
    for (const id of COVERAGE_SOURCE_IDS) {
      const covered = Number(row[COVERAGE_COLUMN_BY_SOURCE_ID[id]])
      const entry = bySource.get(id)!
      entry.total += total
      entry.covered += covered
      entry.byCountry.push({ country: row.country, total, covered })
      const lastSuccessColumn = LAST_SUCCESS_COLUMN_BY_SOURCE_ID[id]
      const rowLastSuccessAt = lastSuccessColumn ? row[lastSuccessColumn] : null
      if (rowLastSuccessAt && (!entry.lastSuccessAt || rowLastSuccessAt > entry.lastSuccessAt)) {
        entry.lastSuccessAt = rowLastSuccessAt
      }
    }
  }

  for (const entry of bySource.values()) {
    entry.byCountry.sort((a, b) => b.total - a.total)
  }

  return COVERAGE_SOURCE_IDS.map((id) => bySource.get(id)!)
}

// A provider rollout moves over days, so an hour-old answer is as good as a
// fresh one. One scan at a time: reloading the page must not start another.
const COVERAGE_CACHE_TTL_MS = 60 * 60 * 1000
let cached: { data: ExternalDataSourceCoverage[]; expiresAt: number } | null = null
let inflight: Promise<ExternalDataSourceCoverage[]> | null = null

/** Answers from the cache; an expired entry is still served while it is renewed. */
export async function readExternalDataCoverage(db: Pool): Promise<ExternalDataSourceCoverage[]> {
  if (cached && cached.expiresAt > Date.now()) return cached.data
  inflight ??= computeExternalDataCoverage(db)
    .then((data) => {
      cached = { data, expiresAt: Date.now() + COVERAGE_CACHE_TTL_MS }
      return data
    })
    .finally(() => {
      inflight = null
    })
  if (!cached) return inflight
  inflight.catch((err: unknown) => {
    console.warn(`[external-data-coverage] refresh failed: ${(err as Error).message}`)
  })
  return cached.data
}
