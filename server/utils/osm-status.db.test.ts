import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Pool } from 'pg'

const url = process.env.TEST_DATABASE_URL
const describeDb = url ? describe : describe.skip

const pool = url ? new Pool({ connectionString: url }) : null
vi.mock('./db', () => ({
  getPool: () => pool,
  withStatementTimeout: (p: Pool, _ms: number, fn: (client: Pool) => unknown) => fn(p),
}))
vi.mock('~/server/crawlers/registry', () => ({
  ensureEnabledCountriesLoaded: vi.fn(),
  listRegisteredCountries: () => [{ code: 'de' }, { code: 'fr' }],
}))
vi.mock('./osm-import-requests', () => ({ getOsmImportRequests: async () => ({}) }))

const { readOsmStatusByCountry } = await import('./osm-status')

describeDb('readOsmStatusByCountry', () => {
  const cleanup = async () => {
    await pool!.query(`DELETE FROM auctions WHERE platform = 'osm-status-test'`)
    await pool!.query(`DELETE FROM osm_local_elements WHERE osm_id = -1`)
  }
  beforeAll(async () => {
    await cleanup()
    for (const id of ['attached', 'other-source', 'none']) {
      await pool!.query(
        `INSERT INTO auctions (platform, external_id, country, region, authority, case_number, title, cancelled, lat, lng)
         VALUES ('osm-status-test', $1, 'de', 'x', 'x', 'x', 'x', false, 1, 1)`, [id])
    }
    for (const [id, source] of [['attached', 'openstreetmap-overpass'], ['other-source', 'geoapify']]) {
      await pool!.query(
        `INSERT INTO location_enrichment (platform, external_id, enrichment, checked_at)
         VALUES ('osm-status-test', $1, $2, now())`, [id, { locationContext: { source: { id: source } } }])
    }
    await pool!.query(
      `INSERT INTO osm_local_elements (osm_type, osm_id, geom, tags, country)
       VALUES ('node', -1, ST_SetSRID(ST_MakePoint(1, 1), 4326), '{}', 'de')`)
  })
  afterAll(async () => {
    await cleanup()
    await pool!.end()
  })

  it('reports which countries hold OSM data and which auctions carry its context', async () => {
    const byCode = Object.fromEntries((await readOsmStatusByCountry()).map((row) => [row.code, row]))

    expect(byCode.de).toMatchObject({ hasData: true, auctionTotal: 3, attachedAuctions: 1, openAuctions: 2 })
    expect(byCode.fr).toMatchObject({ hasData: false, auctionTotal: 0 })
  })
})
