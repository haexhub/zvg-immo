// GIS WP-4 (docs/plans/2026-08-04-gis-wp4-geo-features.md): normalizes
// osm_local_elements (44.5M raw OSM rows, ~90% building, EPSG:4326, tags as
// jsonb) into geo_features — one row per (kind, geometry piece), reprojected
// to EPSG:3035 and pre-split with ST_Subdivide so a KNN query against WP-5's
// nightly precompute job can use the GIST index instead of scanning whole
// coastlines. `kind` replaces the OR-chain tag matching done live today
// (osm-proximity.ts) with a value computed once here.
//
// Idempotent via features_epoch: a full rebuild writes under a new epoch
// (see nextFeaturesEpoch) and only deletes the previous epoch's rows after
// every kind has finished. A crash mid-build leaves the old epoch fully
// intact for a live search to keep reading — nothing is ever deleted before
// the new build is known-complete, and a second run of this task is always
// safe (re-running never doubles a kind, since ST_Subdivide would otherwise
// split the same way twice under the same epoch).
//
// Own connection pool, hard-capped at BUILD_POOL_MAX_CONNECTIONS and
// separate from the app's shared request-serving pool (server/utils/db.ts):
// this job scans the same 20GB osm_local_elements table whose connection
// exhaustion took prod down on 2026-08-03 (the ansible OSM reimport job).
// Meant to run off-peak, triggered manually or via cron — never on the
// request path.
import { Pool } from 'pg'
import { sql } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { pgErrorCode, pgErrorMessage, readDatabaseUrl } from '../utils/db'
import { runExclusiveTask, throwIfTaskAborted } from '../utils/exclusive-task'
import { KIND_MAPPINGS, type KindMapping } from '../utils/geo-feature-kinds'
import {
  clearUnfinishedGeoBuild,
  readUnfinishedGeoBuild,
  saveUnfinishedGeoBuild,
} from '../utils/geo-build-progress'
import { recordTaskRunEnd, recordTaskRunProgress, recordTaskRunStart } from '../utils/task-runs'

const BUILD_POOL_MAX_CONNECTIONS = 2
// Batch job, no latency requirement — generous per-statement ceiling so a
// large kind (e.g. sea/coastline across every imported country) has room to
// finish, while still bounding a genuinely stuck query instead of holding a
// connection (and a lock on the destination rows) forever.
const BUILD_STATEMENT_TIMEOUT_MS = 20 * 60 * 1000

// Transform before subdivide, not after (subdividing in 4326 first and then
// projecting introduces inaccuracies at segment boundaries — see the WP-4
// doc's pitfalls section). MakeValid guards against self-intersecting OSM
// polygons breaking ST_Subdivide. Points/multipoints skip both MakeValid and
// ST_Subdivide entirely: subdividing a point is a no-op that only costs time.
const GEOMETRY_PIECE_JOIN = `
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN GeometryType(o.geom) IN ('POINT', 'MULTIPOINT') THEN ARRAY[ST_Transform(o.geom, 3035)]
      ELSE (SELECT array_agg(piece) FROM ST_Subdivide(ST_Transform(ST_MakeValid(o.geom), 3035), 128) AS piece)
    END AS pieces
  ) _pieces
  CROSS JOIN LATERAL unnest(_pieces.pieces) AS geom_3035
`

export default defineTask({
  meta: {
    name: 'build-geo-features',
    description: 'Rebuild geo_features from osm_local_elements (GIS WP-4).',
  },
  async run(event): Promise<{ result: BuildGeoFeaturesResult | { skipped: true } }> {
    const resumeOnly = event?.payload?.resume === true
    return await runExclusiveTask('build-geo-features', (signal) => runBuildGeoFeatures(signal, resumeOnly))
  },
})

/** `resumeOnly` (boot): continue a build that a restart cut off, or do nothing. */
async function runBuildGeoFeatures(signal: AbortSignal, resumeOnly: boolean): Promise<{ result: BuildGeoFeaturesResult | { skipped: true } }> {
  const url = readDatabaseUrl()
  if (!url) {
    console.log('[build-geo-features] no NUXT_DATABASE_URL configured, skipping')
    return { result: { skipped: true as const } }
  }

  const pool = new Pool({
    connectionString: url,
    max: BUILD_POOL_MAX_CONNECTIONS,
    statement_timeout: BUILD_STATEMENT_TIMEOUT_MS,
    // Otherwise the statement of a killed app keeps running, and holds the
    // rebuild lock against the resumed build, until its own timeout.
    options: '-c client_connection_check_interval=10s',
  })
  try {
    const client = await pool.connect()
    try {
      const db = drizzle(client)
      return { result: await buildTracked(db, signal, resumeOnly) ?? { skipped: true as const } }
    } finally {
      client.release()
    }
  } finally {
    await pool.end()
  }
}

async function buildTracked(
  db: NodePgDatabase,
  signal: AbortSignal,
  resumeOnly: boolean,
): Promise<BuildGeoFeaturesResult | null> {
  try {
    const result = await buildGeoFeatures(db, signal, {
      resumeOnly,
      onStart: () => recordTaskRunStart('build-geo-features'),
      onProgress: (kindsDone, kindsTotal) =>
        recordTaskRunProgress('build-geo-features', { kindsDone, kindsTotal }, { flush: true }),
    })
    if (!result) return null
    await recordTaskRunEnd('build-geo-features', {
      result: { inserted: result.inserted, durationMs: result.durationMs },
    })
    return result
  } catch (err) {
    await recordTaskRunEnd('build-geo-features', { error: pgErrorMessage(err) })
    throw err
  }
}

export interface BuildGeoFeaturesOptions {
  /** Continue an interrupted build under its own epoch, or do nothing. */
  resumeOnly?: boolean
  /** Called once it is clear that there is something to build. */
  onStart?: () => Promise<void>
  onProgress?: (kindsDone: number, kindsTotal: number) => Promise<void>
}

export interface BuildGeoFeaturesResult {
  epoch: number
  /** Rows written by this run; a resumed one does not count earlier kinds. */
  inserted: number
  perKind: Record<string, { inserted: number; skipped: number }>
  deletedStale: number
  durationMs: number
}

/**
 * Rebuilds every kind under a new features_epoch and, only once all of them
 * have committed successfully, deletes rows left over from older epochs.
 * Exported (rather than folded into runBuildGeoFeatures) so tests can drive
 * it directly against a real Postgres connection without going through
 * Nitro's task/runtime-config globals.
 */
export async function buildGeoFeatures(
  db: NodePgDatabase,
  signal: AbortSignal,
  options?: BuildGeoFeaturesOptions & { resumeOnly?: false },
): Promise<BuildGeoFeaturesResult>
export async function buildGeoFeatures(
  db: NodePgDatabase,
  signal: AbortSignal,
  options: BuildGeoFeaturesOptions,
): Promise<BuildGeoFeaturesResult | null>
export async function buildGeoFeatures(
  db: NodePgDatabase,
  signal: AbortSignal,
  { resumeOnly = false, onStart, onProgress }: BuildGeoFeaturesOptions = {},
): Promise<BuildGeoFeaturesResult | null> {
  const startedAt = Date.now()
  await acquireRebuildLock(db)
  try {
    // Read under the lock: until then another process may still be finishing it.
    const unfinished = resumeOnly ? await readUnfinishedGeoBuild(db) : null
    if (resumeOnly && !unfinished) return null
    await onStart?.()
    const epoch = unfinished?.epoch ?? await nextFeaturesEpoch(db)
    const startedIso = unfinished?.startedAt ?? new Date().toISOString()
    const kindsDone = [...unfinished?.kindsDone ?? []]
    console.log(`[build-geo-features] ${unfinished ? 'resume' : 'start'}, epoch=${epoch}, kinds done=${kindsDone.length}`)
    await saveUnfinishedGeoBuild(db, { epoch, startedAt: startedIso, kindsDone, resumes: (unfinished?.resumes ?? -1) + 1 })
    await onProgress?.(kindsDone.length, KIND_MAPPINGS.length)

    const perKind: Record<string, { inserted: number; skipped: number }> = {}
    for (const mapping of KIND_MAPPINGS) {
      if (kindsDone.includes(mapping.kind)) continue
      throwIfTaskAborted(signal)
      // The interrupted run may have written this kind, fully or in part,
      // without getting to note it down.
      if (unfinished) {
        await db.execute(sql`DELETE FROM geo_features WHERE kind = ${mapping.kind} AND features_epoch = ${epoch}`)
      }
      const kindStartedAt = Date.now()
      const outcome = await buildKind(db, mapping, epoch, signal)
      perKind[mapping.kind] = outcome
      console.log(
        `[build-geo-features] kind=${mapping.kind} inserted=${outcome.inserted} skipped=${outcome.skipped} `
        + `in ${((Date.now() - kindStartedAt) / 1000).toFixed(1)}s`,
      )
      kindsDone.push(mapping.kind)
      await saveUnfinishedGeoBuild(db, { epoch, startedAt: startedIso, kindsDone, resumes: 0 })
      await onProgress?.(kindsDone.length, KIND_MAPPINGS.length)
    }

    // Only reached once every kind above has committed without throwing — an
    // aborted or failed run leaves the previous epoch's rows untouched and in
    // service, and simply gets redone (under yet another new epoch) next time.
    throwIfTaskAborted(signal)
    const deletedStale = await swapInEpoch(db, epoch)
    await db.execute(sql`ANALYZE geo_features`)

    const durationMs = Date.now() - startedAt
    console.log(`[build-geo-features] done in ${(durationMs / 1000).toFixed(0)}s, deleted ${deletedStale} stale rows`)

    const inserted = Object.values(perKind).reduce((sum, kind) => sum + kind.inserted, 0)
    return { epoch, inserted, perKind, deletedStale, durationMs }
  } finally {
    // Reached on success and on errors, not when the process is killed: only
    // that leaves the note behind for the next boot.
    await clearUnfinishedGeoBuild(db)
    await releaseRebuildLock(db)
  }
}

// runExclusiveTask only serialises runs inside one Node process. Two app
// containers (or a container plus a manually triggered ad-hoc run) would
// otherwise both read the same MAX(features_epoch) + 1, write under the same
// epoch, and then each delete everything below it — including the rows the
// other one just wrote. A session-level advisory lock makes the whole rebuild
// exclusive database-wide.
//
// Deliberately *not* one big transaction around the rebuild: per-kind implicit
// transactions are the point (see buildKind), and holding a single transaction
// open across a 44.5M-row scan would pin WAL and block autovacuum for hours.
const REBUILD_LOCK_KEY = 4_820_251_104

async function acquireRebuildLock(db: NodePgDatabase): Promise<void> {
  const { rows } = await db.execute<{ locked: boolean }>(sql`SELECT pg_try_advisory_lock(${REBUILD_LOCK_KEY}) AS locked`)
  if (!rows[0]?.locked) {
    throw new Error('[build-geo-features] another rebuild is already running (advisory lock held), skipping this run')
  }
}

async function releaseRebuildLock(db: NodePgDatabase): Promise<void> {
  try {
    await db.execute(sql`SELECT pg_advisory_unlock(${REBUILD_LOCK_KEY})`)
  } catch (err) {
    // The lock dies with the session anyway, so a failed unlock (e.g. the
    // connection already broke) must not mask the original error.
    console.warn(`[build-geo-features] releasing advisory lock failed: ${(err as Error).message}`)
  }
}

// Both tables, not just geo_features: a successful rebuild that produced no
// rows at all (osm_local_elements empty, as it was after the WP-0 reset)
// leaves geo_features empty but geo_features_epochs holding that epoch's
// marker. Counting from geo_features alone would then hand out an already-used
// epoch number, the marker insert would hit ON CONFLICT DO NOTHING, MAX(epoch)
// would stay behind — and readers would ignore every row the rebuild just
// wrote. The epoch counter has to be monotonic across both.
export async function nextFeaturesEpoch(db: NodePgDatabase): Promise<number> {
  const { rows } = await db.execute<{ next_epoch: number }>(sql`
    SELECT GREATEST(
      (SELECT COALESCE(MAX(features_epoch), 0) FROM geo_features),
      (SELECT COALESCE(MAX(epoch), 0) FROM geo_features_epochs)
    ) + 1 AS next_epoch
  `)
  return rows[0]?.next_epoch ?? 1
}

/**
 * Publishes `epoch`: drops every older row and records the completion marker
 * in one transaction. Atomicity is the point — WP-5's metrics job pins itself
 * to MAX(geo_features_epochs.epoch) and then measures against that epoch's
 * rows, so a window where the old rows are already gone but the new marker is
 * not yet visible would have it silently measure against nothing. Returns the
 * number of stale rows removed.
 */
async function swapInEpoch(db: NodePgDatabase, epoch: number): Promise<number> {
  return db.transaction(async (tx) => {
    const { rowCount } = await tx.execute(sql`DELETE FROM geo_features WHERE features_epoch < ${epoch}`)
    // Only now is this epoch complete — readers (WP-5's auction_geo_metrics
    // precompute job) resolve the current epoch via this table, never via
    // MAX(features_epoch) on geo_features directly, so a rebuild in progress
    // is never mistaken for done (see schema/geo.ts's geoFeaturesEpochs
    // comment).
    await tx.execute(sql`INSERT INTO geo_features_epochs (epoch) VALUES (${epoch}) ON CONFLICT (epoch) DO NOTHING`)
    return rowCount ?? 0
  })
}

function whereSql(mapping: KindMapping, epoch: number) {
  return sql.raw(typeof mapping.where === 'string' ? mapping.where : mapping.where(epoch))
}

// One INSERT ... SELECT per kind (committed as its own implicit transaction,
// not batched into a shared one) so a failure in kind 14 never rolls back the
// 13 before it, and a stuck kind never holds a lock for the whole run.
async function buildKind(
  db: NodePgDatabase,
  mapping: KindMapping,
  epoch: number,
  signal: AbortSignal,
): Promise<{ inserted: number; skipped: number }> {
  throwIfTaskAborted(signal)
  const where = whereSql(mapping, epoch)
  const query = sql`
    INSERT INTO geo_features (kind, name, country, osm_type, osm_id, geom_3035, features_epoch)
    SELECT ${mapping.kind}, o.tags ->> 'name', o.country, o.osm_type, o.osm_id, geom_3035, ${epoch}
    FROM osm_local_elements o
    ${sql.raw(GEOMETRY_PIECE_JOIN)}
    WHERE ${where}
  `
  try {
    const res = await db.execute(query)
    return { inserted: res.rowCount ?? 0, skipped: 0 }
  } catch (err) {
    // A single OSM element whose geometry ST_MakeValid/ST_Transform/
    // ST_Subdivide can't process (e.g. a self-intersecting ring GEOS can't
    // reconcile, or an out-of-range coordinate) fails the whole set-based
    // INSERT. Falling back to a per-row pass isolates that one element
    // instead of losing the entire kind — see the WP-4 doc's "ungültige
    // Geometrien" pitfall: silently dropping a broken kind wholesale is
    // worse than a kind missing a handful of rows, but it must be logged,
    // not swallowed.
    //
    // Only for row-local failures, though: a systemic one (missing column,
    // no permission, statement timeout, disk full) fails every row too, and
    // the per-row pass would then report the whole kind as "skipped" —
    // a successful-looking rebuild that goes on to delete the previous
    // epoch's still-good rows.
    if (isSystemicDatabaseError(err)) throw err
    console.warn(
      `[build-geo-features] kind=${mapping.kind} bulk insert failed (${pgErrorMessage(err)}), retrying row by row`,
    )
    return await buildKindPerRow(db, mapping, epoch, signal, err)
  }
}

// SQLSTATE classes that can never be caused by one bad geometry:
// 08 connection, 28 invalid authorization, 2B/2D/40 transaction state,
// 42 syntax/access rule (missing table/column, no permission),
// 53 insufficient resources, 54 program limit, 57 operator intervention
// (incl. 57014 statement_timeout), 58 external system error.
const SYSTEMIC_SQLSTATE_CLASSES = ['08', '28', '2B', '2D', '40', '42', '53', '54', '57', '58']

export function isSystemicDatabaseError(err: unknown): boolean {
  // pgErrorCode, not err.code: queries go through Drizzle, which hides the
  // SQLSTATE inside DrizzleQueryError.cause. Reading err.code directly would
  // classify every systemic failure as a single bad geometry — the per-row
  // pass would then report the whole kind as "skipped" and the rebuild would
  // go on to delete the previous epoch's still-good rows.
  const code = pgErrorCode(err)
  return code !== undefined && SYSTEMIC_SQLSTATE_CLASSES.includes(code.slice(0, 2))
}

async function buildKindPerRow(
  db: NodePgDatabase,
  mapping: KindMapping,
  epoch: number,
  signal: AbortSignal,
  bulkError: unknown,
): Promise<{ inserted: number; skipped: number }> {
  // country is part of osm_local_elements' identity (see schema/geo.ts): a
  // border feature can have one row per country, so a candidate must carry
  // its own country through to rowSql — filtering by osm_type/osm_id alone
  // would match every country's row for a shared element and insert it once
  // per candidate per matching row instead of once per row.
  const { rows: candidates } = await db.execute<{ osm_type: string; osm_id: number; country: string }>(sql`
    SELECT o.osm_type, o.osm_id, o.country FROM osm_local_elements o WHERE ${whereSql(mapping, epoch)}
  `)

  let inserted = 0
  let skipped = 0
  for (const { osm_type, osm_id, country } of candidates) {
    throwIfTaskAborted(signal)
    try {
      const res = await db.execute(sql`
        INSERT INTO geo_features (kind, name, country, osm_type, osm_id, geom_3035, features_epoch)
        SELECT ${mapping.kind}, o.tags ->> 'name', o.country, o.osm_type, o.osm_id, geom_3035, ${epoch}
        FROM osm_local_elements o
        ${sql.raw(GEOMETRY_PIECE_JOIN)}
        WHERE o.osm_type = ${osm_type} AND o.osm_id = ${osm_id} AND o.country = ${country}
      `)
      inserted += res.rowCount ?? 0
    } catch (err) {
      if (isSystemicDatabaseError(err)) throw err
      skipped++
      console.warn(`[build-geo-features] kind=${mapping.kind} skipped ${osm_type}/${osm_id}/${country}: ${pgErrorMessage(err)}`)
    }
  }
  // Every single candidate failing is not "a handful of broken geometries" —
  // it's the bulk error having been systemic after all, under a SQLSTATE the
  // classification above doesn't cover. Surface it instead of reporting an
  // empty kind as a successful rebuild.
  if (inserted === 0 && skipped === candidates.length && candidates.length > 0) throw bulkError
  return { inserted, skipped }
}
