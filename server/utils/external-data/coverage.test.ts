import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'

afterEach(() => {
  vi.useRealTimers()
  vi.resetModules()
})

const row = (total: string) => ({ country: 'de', geocoded_total: total })

/** Only the coverage scan reaches `scan`, not BEGIN, SET LOCAL and COMMIT. */
function poolOf(scan: () => Promise<unknown>): Pool {
  const query = async (config: { text: string }) => config.text.includes('location_enrichment') ? scan() : { rows: [] }
  return { connect: async () => ({ query, release: () => {} }) } as unknown as Pool
}

describe('readExternalDataCoverage', () => {
  it('shares one scan between requests and serves the old answer while renewing it', async () => {
    vi.useFakeTimers()
    const { readExternalDataCoverage } = await import('./coverage')
    const query = vi.fn().mockResolvedValueOnce({ rows: [row('1')] }).mockResolvedValueOnce({ rows: [row('2')] })
    const db = poolOf(query)

    const [first] = await Promise.all([readExternalDataCoverage(db), readExternalDataCoverage(db)])
    expect(first[0]!.total).toBe(1)
    expect(query).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(61 * 60 * 1000)
    expect((await readExternalDataCoverage(db))[0]!.total).toBe(1)
    await vi.advanceTimersByTimeAsync(0)
    expect((await readExternalDataCoverage(db))[0]!.total).toBe(2)
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('does not remember a failure', async () => {
    const { readExternalDataCoverage } = await import('./coverage')
    const query = vi.fn().mockRejectedValueOnce(new Error('Query read timeout')).mockResolvedValueOnce({ rows: [row('1')] })
    const db = poolOf(query)
    await expect(readExternalDataCoverage(db)).rejects.toThrow('Query read timeout')
    expect((await readExternalDataCoverage(db))[0]!.total).toBe(1)
  })
})

const TEST_DB = process.env.TEST_DATABASE_URL
const describeDb = TEST_DB ? describe : describe.skip

describeDb('computeExternalDataCoverage (real Postgres)', () => {
  const COUNTRY = 'zz-coverage'
  let pool: Pool

  async function seed(id: string, enrichment: unknown, lat: number | null = 52): Promise<void> {
    await pool.query(
      `INSERT INTO auctions (platform, external_id, country, region, authority, case_number, cancelled, lat, lng)
       VALUES ($1, $2, $1, 'Test', 'Test', '1 K 1/26', false, $3, 13)`,
      [COUNTRY, id, lat],
    )
    if (enrichment) {
      await pool.query(
        'INSERT INTO location_enrichment (platform, external_id, enrichment, checked_at) VALUES ($1, $2, $3, now())',
        [COUNTRY, id, JSON.stringify(enrichment)],
      )
    }
  }

  const clean = () => pool.query('DELETE FROM auctions WHERE platform = $1', [COUNTRY])

  beforeAll(async () => {
    const { Pool } = await import('pg')
    pool = new Pool({ connectionString: TEST_DB })
  })
  beforeEach(clean)
  afterAll(async () => {
    await clean()
    await pool.end()
  })

  it('counts each source, and treats missing, null and empty parts as not covered', async () => {
    await seed('full', {
      hazards: [{ hazard: 'flood' }, { hazard: 'wildfire' }],
      marketComparison: { sources: [{ id: 'fr-dvf-geolocated' }] },
      locationContext: {
        environment: {
          airQuality: { checkedAt: '2026-12-02' },
          climateNormals: { checkedAt: '2026-12-03' },
          reportedNoise: [{ checkedAt: '2026-12-01' }, { checkedAt: '2026-12-04' }],
        },
      },
    })
    await seed('nulls', { hazards: null, marketComparison: null, locationContext: { environment: { airQuality: null, reportedNoise: [] } } })
    await seed('no-context', { hazards: [], locationContext: null })
    await seed('unchecked', null)
    // Coordinates can be withdrawn later; the source still succeeded then.
    await seed('not-geocoded', {
      hazards: [{ hazard: 'flood' }],
      locationContext: { environment: { airQuality: { checkedAt: '2026-12-09' } } },
    }, null)

    const { computeExternalDataCoverage } = await import('./coverage')
    const sources = await computeExternalDataCoverage(pool)
    const own = sources.map((source) => [source.id, source.byCountry.find((entry) => entry.country === COUNTRY)])
    expect(own).toEqual(sources.map((source) => [source.id, { country: COUNTRY, total: 4, covered: 1 }]))
    expect(sources.find((source) => source.id === 'eea-environmental-noise-directive')!.lastSuccessAt).toBe('2026-12-04')
    expect(sources.find((source) => source.id === 'cams-air-quality')!.lastSuccessAt).toBe('2026-12-09')
  })
})
