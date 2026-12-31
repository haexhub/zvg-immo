// Remembers how far a geo_features build has got until it ends. A restart kills
// the build without ending it, so a note that outlives its process lets the
// boot plugin continue it instead of scanning all of osm_local_elements again.

import { eq, gte, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { appSettings, geoFeaturesEpochs } from '../db/schema'
import { upsertSetting } from './app-settings-store'
import { GEO_FEATURES_DEFINITION } from './geo-feature-kinds'

const UNFINISHED_BUILD_KEY = 'geo_features_unfinished_build'
const COVERED_IMPORT_KEY = 'geo_features_covered_import'

// A build that keeps dying on the same kind must not repeat that on each boot.
const MAX_RESUMES_WITHOUT_PROGRESS = 3

// An interruption this long is no deploy any more.
const MAX_AGE_MS = 24 * 60 * 60 * 1000

export interface UnfinishedGeoBuild {
  epoch: number
  startedAt: string
  /** GEO_FEATURES_DEFINITION the finished kinds were built with. */
  definition: string
  kindsDone: string[]
  /** Resumes since the last finished kind. */
  resumes: number
}

function isUnfinishedGeoBuild(value: unknown): value is UnfinishedGeoBuild {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.epoch === 'number' && typeof v.startedAt === 'string' && typeof v.definition === 'string'
    && Array.isArray(v.kindsDone) && typeof v.resumes === 'number'
}

/** The build to continue, or null when there is none worth continuing.
 *  `outdated`: its finished kinds do not fit the ones still to be built, so it
 *  has to start over. */
export async function readUnfinishedGeoBuild(
  db: NodePgDatabase,
  now = Date.now(),
): Promise<(UnfinishedGeoBuild & { outdated: boolean }) | null> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, UNFINISHED_BUILD_KEY))
  const build = row?.value
  if (!isUnfinishedGeoBuild(build)) return null
  if (build.resumes >= MAX_RESUMES_WITHOUT_PROGRESS || !(now - Date.parse(build.startedAt) < MAX_AGE_MS)) {
    console.log(`[build-geo-features] not resuming epoch ${build.epoch}: too old or interrupted too often`)
    return null
  }
  // Already published, by the run that wrote the note or a later one: readers
  // use it, so its rows must not be touched any more.
  const published = await db.select({ epoch: geoFeaturesEpochs.epoch }).from(geoFeaturesEpochs)
    .where(gte(geoFeaturesEpochs.epoch, build.epoch)).limit(1)
  if (published.length > 0) return null
  const outdated = build.definition !== GEO_FEATURES_DEFINITION || (await newestOsmImport(db) ?? 0) > Date.parse(build.startedAt)
  if (outdated) console.log(`[build-geo-features] epoch ${build.epoch} is outdated: rules or OSM data changed meanwhile`)
  return { ...build, outdated }
}

/** `imported_at` (ms) of the newest visible import, null without OSM data.
 *  An import replaces all rows of a country, so one row per country tells.
 *  Hops from country to country through the index: the table has tens of
 *  millions of rows. */
export async function newestOsmImport(db: NodePgDatabase): Promise<number | null> {
  const { rows } = await db.execute<{ ms: number | null }>(sql`
    WITH RECURSIVE imports AS (
      (SELECT country, imported_at FROM osm_local_elements ORDER BY country LIMIT 1)
      UNION ALL
      SELECT next.country, next.imported_at
      FROM imports, LATERAL (
        SELECT o.country, o.imported_at FROM osm_local_elements o
        WHERE o.country > imports.country ORDER BY o.country LIMIT 1
      ) next
    )
    SELECT floor(extract(epoch FROM max(imported_at)) * 1000)::float8 AS ms FROM imports
  `)
  return rows[0]?.ms ?? null
}

/** The import job loads each country into a staging table of its own first. */
export async function osmImportRunning(db: NodePgDatabase): Promise<boolean> {
  const { rows } = await db.execute(sql`
    SELECT 1 FROM pg_tables WHERE starts_with(tablename, 'osm_local_elements_staging_') LIMIT 1
  `)
  return rows.length > 0
}

/** Newest import the last fresh build could see when it started. Not the time
 *  of that build: `imported_at` is the start of the import's transaction, which
 *  may commit after a build that began later. */
export async function readCoveredOsmImport(db: NodePgDatabase): Promise<number> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, COVERED_IMPORT_KEY))
  return typeof row?.value === 'number' ? row.value : 0
}

export async function saveCoveredOsmImport(db: NodePgDatabase): Promise<void> {
  await upsertSetting(db, COVERED_IMPORT_KEY, await newestOsmImport(db) ?? 0)
}

export async function saveUnfinishedGeoBuild(db: NodePgDatabase, build: UnfinishedGeoBuild): Promise<void> {
  await upsertSetting(db, UNFINISHED_BUILD_KEY, build)
}

/** Best-effort: it runs in a `finally` and must not hide the original error. */
export async function clearUnfinishedGeoBuild(db: NodePgDatabase): Promise<void> {
  try {
    await upsertSetting(db, UNFINISHED_BUILD_KEY, {})
  } catch (err) {
    console.warn(`[build-geo-features] clearing the build note failed: ${(err as Error).message}`)
  }
}
