import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool, PoolClient } from 'pg'

vi.stubGlobal('defineTask', (definition: unknown) => definition)

const { buildGeoFeatures } = await import('./build-geo-features')
const { readUnfinishedGeoBuild, saveUnfinishedGeoBuild } = await import('../utils/geo-build-progress')
const { KIND_MAPPINGS } = await import('../utils/geo-feature-kinds')

// Needs a disposable database and no other suite beside it, see the header of
// build-geo-features.test.ts.
const TEST_DB = process.env.TEST_DATABASE_URL
const describeDb = TEST_DB ? describe : describe.skip
const COUNTRY = 'zz-geo-resume-test'

describeDb('resuming a geo_features build (real Postgres)', () => {
  let pool: Pool
  let client: PoolClient

  async function clean(): Promise<void> {
    await pool.query('DELETE FROM geo_features WHERE country = $1', [COUNTRY])
    await pool.query('DELETE FROM osm_local_elements WHERE country = $1', [COUNTRY])
    await pool.query('DELETE FROM geo_features_epochs')
    await pool.query("DELETE FROM app_settings WHERE key = 'geo_features_unfinished_build'")
  }

  beforeAll(async () => {
    const { Pool } = await import('pg')
    pool = new Pool({ connectionString: TEST_DB })
    const { rows } = await pool.query('SELECT 1 FROM osm_local_elements WHERE country <> $1 LIMIT 1', [COUNTRY])
    if (rows.length > 0) throw new Error('TEST_DATABASE_URL must point at a disposable database')
    client = await pool.connect()
  })
  beforeEach(async () => {
    await clean()
    await pool.query(
      `INSERT INTO osm_local_elements (osm_type, osm_id, country, tags, geom) VALUES
         ('node', 910001, $1, '{"natural":"coastline"}', ST_SetSRID(ST_MakePoint(13, 54), 4326)),
         ('node', 910002, $1, '{"natural":"water"}', ST_SetSRID(ST_MakePoint(13, 52), 4326))`,
      [COUNTRY],
    )
  })
  afterAll(async () => {
    await clean()
    client.release()
    await pool.end()
  })

  const features = async () => (await pool.query<{ kind: string; features_epoch: number }>(
    'SELECT kind, features_epoch FROM geo_features WHERE country = $1 ORDER BY kind', [COUNTRY])).rows

  it('keeps finished kinds, replaces a half-written one and completes the same epoch', async () => {
    const db = drizzle(client)
    const insert = (kind: string, osmId: number) => pool.query(
      `INSERT INTO geo_features (kind, country, osm_type, osm_id, geom_3035, features_epoch)
       VALUES ($1, $2, 'node', $3, ST_SetSRID(ST_MakePoint(4500000, 3300000), 3035), 7)`,
      [kind, COUNTRY, osmId],
    )
    await insert('sea', 1)
    // Written, but the process died before it could note the kind down.
    await insert('lake', 910002)
    await saveUnfinishedGeoBuild(db, { epoch: 7, startedAt: new Date().toISOString(), kindsDone: ['sea'], resumes: 0 })

    const progress: number[] = []
    const result = await buildGeoFeatures(db, new AbortController().signal, {
      unfinished: await readUnfinishedGeoBuild(db),
      onProgress: async (done) => { progress.push(done) },
    })

    expect(result).toMatchObject({ epoch: 7, inserted: 1 })
    expect(result.perKind).not.toHaveProperty('sea')
    expect(await features()).toEqual([{ kind: 'lake', features_epoch: 7 }, { kind: 'sea', features_epoch: 7 }])
    expect(progress[0]).toBe(1)
    expect(progress.at(-1)).toBe(KIND_MAPPINGS.length)
    expect(await readUnfinishedGeoBuild(db)).toBeNull()
  })

  it('gives up on an old build and on one that never gets further', async () => {
    const db = drizzle(client)
    const build = { epoch: 7, startedAt: new Date().toISOString(), kindsDone: [], resumes: 2 }
    await saveUnfinishedGeoBuild(db, build)
    expect(await readUnfinishedGeoBuild(db)).toEqual(build)
    expect(await readUnfinishedGeoBuild(db, Date.now() + 25 * 60 * 60 * 1000)).toBeNull()
    await saveUnfinishedGeoBuild(db, { ...build, resumes: 3 })
    expect(await readUnfinishedGeoBuild(db)).toBeNull()
  })

  it('leaves nothing to resume after a build that failed on its own', async () => {
    const db = drizzle(client)
    const abort = new AbortController()
    await expect(buildGeoFeatures(db, abort.signal, {
      onProgress: async (done) => { if (done === 1) abort.abort(new Error('stop')) },
    })).rejects.toThrow('stop')
    expect(await readUnfinishedGeoBuild(db)).toBeNull()
  })
})
