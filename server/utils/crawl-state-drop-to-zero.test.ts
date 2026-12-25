import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CrawlResult } from '~/types/auction'
import { recordCrawlScope } from './crawl-state'
import { getPool } from './db'

vi.mock('./db', () => ({ getPool: vi.fn() }))

// Real-Postgres suite, skipped without TEST_DATABASE_URL (migrations applied):
// the guard lives in the upsert's WHERE clause.
const TEST_DB = process.env.TEST_DATABASE_URL
const describeDb = TEST_DB ? describe : describe.skip
const COUNTRY = 'zz-crawl-state-drop-test'

describeDb('recordCrawlScope with zero listings (real Postgres)', () => {
  let pool: import('pg').Pool
  const clear = () => pool.query('DELETE FROM crawl_state WHERE country = $1', [COUNTRY])

  beforeAll(async () => {
    const { Pool } = await import('pg')
    pool = new Pool({ connectionString: TEST_DB })
    await clear()
    vi.mocked(getPool).mockReturnValue(pool)
  })

  afterAll(async () => {
    await clear()
    await pool.end()
  })

  it.each([
    ['rejects zero right after a large listing', 'a', 20, '2026-12-01T01:00:00.000Z', false],
    ['accepts zero after a small listing', 'b', 19, '2026-12-01T01:00:00.000Z', true],
    ['accepts zero once the scope has been stale for a week', 'c', 20, '2026-12-08T01:00:00.000Z', true],
  ])('%s', async (_name, region, previousCount, at, advances) => {
    await pool.query(
      `INSERT INTO crawl_state (country, region, platform, last_success_at, auction_count) VALUES ($1, $2, 'kip', '2026-12-01T00:00:00Z', $3)`,
      [COUNTRY, region, previousCount],
    )

    await recordCrawlScope(COUNTRY, region, { platform: 'kip', platformsSucceeded: ['kip'], auctions: [] } as unknown as CrawlResult, at)

    const { rows } = await pool.query<{ last_success_at: Date }>(
      'SELECT last_success_at FROM crawl_state WHERE country = $1 AND region = $2', [COUNTRY, region],
    )
    expect(rows[0]!.last_success_at.toISOString() === at).toBe(advances)
  })
})
