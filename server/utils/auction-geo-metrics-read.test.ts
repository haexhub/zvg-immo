import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'

const TEST_DB = process.env.TEST_DATABASE_URL
const describeDb = TEST_DB ? describe : describe.skip

let pool: Pool
vi.mock('./db', () => ({ getPool: () => pool }))

const { readAuctionGeoMetrics } = await import('./auction-geo-metrics-read')

const COVERED = 'zz-read-covered'
const UNCOVERED = 'zz-read-uncovered'
const PLATFORM = 'zz-geo-read-test'

async function seedAuction(externalId: string, country: string, distSea: number | null, density: number): Promise<void> {
  await pool.query(
    `INSERT INTO auctions (platform, external_id, country, region, authority, case_number, cancelled)
     VALUES ($1, $2, $3, 'Test', 'Test', '1', false)`,
    [PLATFORM, externalId, country],
  )
  await pool.query(
    `INSERT INTO auction_geo_metrics (platform, external_id, dist_sea_m, tourism_density_count, attraction_density_count, features_epoch, computed_at)
     VALUES ($1, $2, $3, $4, $4, 1, now())`,
    [PLATFORM, externalId, distSea, density],
  )
}

async function cleanup(): Promise<void> {
  await pool.query('DELETE FROM auction_geo_metrics WHERE platform = $1', [PLATFORM])
  await pool.query('DELETE FROM auctions WHERE platform = $1', [PLATFORM])
  await pool.query('DELETE FROM geo_features WHERE country = $1', [COVERED])
}

describeDb('readAuctionGeoMetrics (real Postgres)', () => {
  beforeAll(async () => {
    const { Pool } = await import('pg')
    pool = new Pool({ connectionString: TEST_DB })
  })

  beforeEach(async () => {
    await cleanup()
    await pool.query(
      `INSERT INTO geo_features (kind, country, geom_3035, features_epoch)
       VALUES ('lake', $1, ST_SetSRID(ST_MakePoint(4000000, 3000000), 3035), 1)`,
      [COVERED],
    )
  })

  afterAll(async () => {
    await cleanup()
    await pool.end()
  })

  it('returns the measurements for a country with geodata', async () => {
    await seedAuction('1', COVERED, 1200, 3)
    expect(await readAuctionGeoMetrics(PLATFORM, '1')).toMatchObject({ distSeaM: 1200, tourismDensityCount: 3 })
  })

  it('reports nothing for a country without geodata, even next to a neighbour\'s coast', async () => {
    await seedAuction('2', UNCOVERED, 1200, 3)
    expect(await readAuctionGeoMetrics(PLATFORM, '2')).toBeNull()
  })

  it('reports nothing for a row computed before the country was imported', async () => {
    await seedAuction('3', COVERED, null, 0)
    expect(await readAuctionGeoMetrics(PLATFORM, '3')).toBeNull()
  })
})
