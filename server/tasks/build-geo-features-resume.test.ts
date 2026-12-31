import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool, PoolClient } from 'pg'

vi.stubGlobal('defineTask', (definition: unknown) => definition)

const { buildGeoFeatures } = await import('./build-geo-features')
const { newestOsmImport, osmImportRunning, readCoveredOsmImport, readUnfinishedGeoBuild, saveUnfinishedGeoBuild } = await import('../utils/geo-build-progress')
const { GEO_FEATURES_DEFINITION: definition, KIND_MAPPINGS } = await import('../utils/geo-feature-kinds')

// Needs a disposable database and no other suite beside it, see the header of
// build-geo-features.test.ts.
const TEST_DB = process.env.TEST_DATABASE_URL
const describeDb = TEST_DB ? describe : describe.skip
const COUNTRY = 'zz-geo-resume-test'

describeDb('resuming a geo_features build (real Postgres)', () => {
  let pool: Pool
  let client: PoolClient | undefined
  const db = () => drizzle(client!)

  async function clean(): Promise<void> {
    await pool.query('DELETE FROM geo_features WHERE country = $1', [COUNTRY])
    await pool.query('DELETE FROM osm_local_elements WHERE country = $1', [COUNTRY])
    await pool.query('DELETE FROM geo_features_epochs')
    await pool.query("DELETE FROM app_settings WHERE key IN ('geo_features_unfinished_build', 'geo_features_covered_import')")
  }

  beforeAll(async () => {
    const { Pool } = await import('pg')
    pool = new Pool({ connectionString: TEST_DB })
    for (const table of ['osm_local_elements', 'geo_features']) {
      const { rows } = await pool.query(`SELECT 1 FROM ${table} WHERE country <> $1 LIMIT 1`, [COUNTRY])
      if (rows.length > 0) throw new Error(`${table} holds other rows: TEST_DATABASE_URL must point at a disposable database`)
    }
    client = await pool.connect()
  })
  beforeEach(async () => {
    await clean()
    await pool.query(
      `INSERT INTO osm_local_elements (osm_type, osm_id, country, tags, geom, imported_at) VALUES
         ('node', 910001, $1, '{"natural":"coastline"}', ST_SetSRID(ST_MakePoint(13, 54), 4326), now() - interval '1 hour'),
         ('node', 910002, $1, '{"natural":"water"}', ST_SetSRID(ST_MakePoint(13, 52), 4326), now() - interval '1 hour')`,
      [COUNTRY],
    )
  })
  afterAll(async () => {
    try {
      // Without a client the check above failed: not our data to clean up.
      if (client) await clean()
    } finally {
      client?.release()
      await pool.end()
    }
  })

  const features = async () => (await pool.query<{ kind: string; features_epoch: number }>(
    'SELECT kind, features_epoch FROM geo_features WHERE country = $1 ORDER BY kind', [COUNTRY])).rows

  it('keeps finished kinds, replaces a half-written one and completes the same epoch', async () => {
    const insert = (kind: string, osmId: number) => pool.query(
      `INSERT INTO geo_features (kind, country, osm_type, osm_id, geom_3035, features_epoch)
       VALUES ($1, $2, 'node', $3, ST_SetSRID(ST_MakePoint(4500000, 3300000), 3035), 7)`,
      [kind, COUNTRY, osmId],
    )
    await insert('sea', 1)
    // Written, but the process died before it could note the kind down.
    await insert('lake', 910002)
    await saveUnfinishedGeoBuild(db(), { epoch: 7, startedAt: new Date().toISOString(), definition, kindsDone: ['sea'], resumes: 0 })

    const progress: number[] = []
    const result = await buildGeoFeatures(db(), new AbortController().signal, {
      resumeOnly: true,
      onProgress: async (done) => { progress.push(done) },
    })

    expect(result).toMatchObject({ epoch: 7, inserted: 1 })
    expect(result!.perKind).not.toHaveProperty('sea')
    expect(await features()).toEqual([{ kind: 'lake', features_epoch: 7 }, { kind: 'sea', features_epoch: 7 }])
    expect(progress[0]).toBe(1)
    expect(progress.at(-1)).toBe(KIND_MAPPINGS.length)
    expect(await readUnfinishedGeoBuild(db())).toBeNull()
  })

  it('notes the newest import a fresh build covers', async () => {
    expect(await readCoveredOsmImport(db())).toBe(0)
    await buildGeoFeatures(db(), new AbortController().signal)
    expect(await readCoveredOsmImport(db())).toBe(await newestOsmImport(db()))
    expect(await readCoveredOsmImport(db())).toBeGreaterThan(Date.now() - 2 * 60 * 60 * 1000)

    expect(await osmImportRunning(db())).toBe(false)
    await pool.query('CREATE TABLE osm_local_elements_staging_zz (id int)')
    try {
      expect(await osmImportRunning(db())).toBe(true)
    } finally {
      await pool.query('DROP TABLE osm_local_elements_staging_zz')
    }
  })

  it('gives up on an old build and on one that never gets further', async () => {
    const build = { epoch: 7, startedAt: new Date().toISOString(), definition, kindsDone: [], resumes: 2 }
    await saveUnfinishedGeoBuild(db(), build)
    expect(await readUnfinishedGeoBuild(db())).toEqual({ ...build, outdated: false })
    expect(await readUnfinishedGeoBuild(db(), Date.now() + 25 * 60 * 60 * 1000)).toBeNull()
    await saveUnfinishedGeoBuild(db(), { ...build, resumes: 3 })
    expect(await readUnfinishedGeoBuild(db())).toBeNull()
  })

  it.each([
    ['an OSM import', { startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), definition }],
    ['changed rules', { startedAt: new Date().toISOString(), definition: 'other' }],
  ])('starts over after %s instead of mixing old and new kinds', async (_, note) => {
    await pool.query(
      `INSERT INTO geo_features (kind, country, osm_type, osm_id, geom_3035, features_epoch)
       VALUES ('sea', $1, 'node', 1, ST_SetSRID(ST_MakePoint(4500000, 3300000), 3035), 7)`, [COUNTRY])
    await saveUnfinishedGeoBuild(db(), { epoch: 7, ...note, kindsDone: ['sea'], resumes: 0 })
    const result = await buildGeoFeatures(db(), new AbortController().signal, { resumeOnly: true })
    expect(result).toMatchObject({ epoch: 8, inserted: 2 })
    expect(await features()).toEqual([{ kind: 'lake', features_epoch: 8 }, { kind: 'sea', features_epoch: 8 }])
  })

  it('does not touch an epoch that is already published', async () => {
    await saveUnfinishedGeoBuild(db(), { epoch: 7, startedAt: new Date().toISOString(), definition, kindsDone: ['sea'], resumes: 0 })
    await pool.query('INSERT INTO geo_features_epochs (epoch) VALUES (7)')
    await pool.query(
      `INSERT INTO geo_features (kind, country, osm_type, osm_id, geom_3035, features_epoch)
       VALUES ('lake', $1, 'node', 1, ST_SetSRID(ST_MakePoint(4500000, 3300000), 3035), 7)`, [COUNTRY])
    const onStart = vi.fn()
    expect(await buildGeoFeatures(db(), new AbortController().signal, { resumeOnly: true, onStart })).toBeNull()
    expect(onStart).not.toHaveBeenCalled()
    expect(await features()).toEqual([{ kind: 'lake', features_epoch: 7 }])
  })

  it('leaves nothing to resume after a build that failed on its own', async () => {
    const abort = new AbortController()
    await expect(buildGeoFeatures(db(), abort.signal, {
      onProgress: async (done) => { if (done === 1) abort.abort(new Error('stop')) },
    })).rejects.toThrow('stop')
    expect(await readUnfinishedGeoBuild(db())).toBeNull()
  })
})
