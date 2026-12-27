import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'
import { GEO_METRIC_CATEGORIES } from '../utils/geo-metric-categories'
import { MEASURED_GEO_FEATURE_KINDS } from '../db/schema/geo'

vi.stubGlobal('defineTask', (definition: unknown) => definition)

const { buildAuctionGeoMetrics } = await import('./build-auction-geo-metrics')

it('has an index for every kind the search filters measure', () => {
  expect(MEASURED_GEO_FEATURE_KINDS).toEqual(expect.arrayContaining(GEO_METRIC_CATEGORIES.map((category) => category.kind)))
})

// Needs a disposable database, see build-auction-geo-metrics.test.ts.
const TEST_DB = process.env.TEST_DATABASE_URL
const describeDb = TEST_DB ? describe : describe.skip
const PLATFORM = 'zz-geo-order-test'

describeDb('order of the measuring run (real Postgres)', () => {
  let pool: Pool
  let disposable = false

  async function clean(): Promise<void> {
    await pool.query('DELETE FROM auctions WHERE platform = $1', [PLATFORM])
    await pool.query('DELETE FROM geo_features_epochs')
  }

  beforeAll(async () => {
    const { Pool } = await import('pg')
    pool = new Pool({ connectionString: TEST_DB })
    const { rows } = await pool.query('SELECT 1 FROM auctions WHERE lat IS NOT NULL AND platform <> $1 LIMIT 1', [PLATFORM])
    const { rows: epochs } = await pool.query('SELECT 1 FROM geo_features_epochs LIMIT 1')
    if (rows.length > 0 || epochs.length > 0) throw new Error('TEST_DATABASE_URL must point at a disposable database')
    disposable = true
  })
  beforeEach(clean)
  afterAll(async () => {
    try {
      if (disposable) await clean()
    } finally {
      await pool.end()
    }
  })

  it('measures new and moved auctions first, then the ones still listed', async () => {
    const seed = (id: string, lastSeen: string) => pool.query(
      `INSERT INTO auctions (platform, external_id, country, region, authority, case_number, cancelled, lat, lng, last_seen_at)
       VALUES ($1, $2, 'zz', 'Test', 'Test', '1 K 1/26', false, 52, 13, $3)`,
      [PLATFORM, id, lastSeen],
    )
    await seed('expired', '2026-01-01')
    await seed('listed', '2026-12-01')
    await seed('moved', '2026-01-01')
    await pool.query('INSERT INTO geo_features_epochs (epoch) VALUES (1)')

    const client = await pool.connect()
    try {
      const signal = new AbortController().signal
      await buildAuctionGeoMetrics(drizzle(client), signal)
      await pool.query('UPDATE auctions SET lat = 53 WHERE platform = $1 AND external_id = $2', [PLATFORM, 'moved'])
      await seed('new', '2026-12-02')
      await pool.query('INSERT INTO geo_features_epochs (epoch) VALUES (2)')

      const progress: string[] = []
      const result = await buildAuctionGeoMetrics(drizzle(client), signal, async (done, total) => {
        progress.push(`${done}/${total}`)
      })
      expect(result).toMatchObject({ epoch: 2, candidates: 4, computed: 4, skipped: 0 })
      expect(progress).toEqual(['1/4', '2/4', '3/4', '4/4'])
    } finally {
      client.release()
    }
    const { rows } = await pool.query<{ external_id: string }>(
      'SELECT external_id FROM auction_geo_metrics WHERE platform = $1 ORDER BY computed_at', [PLATFORM])
    expect(rows.map((row) => row.external_id)).toEqual(['new', 'moved', 'listed', 'expired'])
  })
})
