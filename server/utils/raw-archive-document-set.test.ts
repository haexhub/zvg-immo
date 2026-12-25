import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/node-postgres'
import { getDb } from './db'
import { archiveDocumentSet } from './raw-archive'

vi.mock('./db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./db')>()),
  getDb: vi.fn(),
}))

// Real-Postgres suite, skipped without TEST_DATABASE_URL (migrations applied):
// the version bump is computed in SQL, which a mocked query() cannot check.
const TEST_DB = process.env.TEST_DATABASE_URL
const describeDb = TEST_DB ? describe : describe.skip
const PLATFORM = 'zz-raw-archive-document-set-test'

describeDb('archiveDocumentSet (real Postgres)', () => {
  let pool: import('pg').Pool
  const clear = async () => {
    await pool.query('DELETE FROM artifact_versions WHERE platform = $1', [PLATFORM])
    await pool.query('DELETE FROM auctions WHERE platform = $1', [PLATFORM])
    await pool.query('DELETE FROM artifact_blobs WHERE content_hash = $1', [PLATFORM])
  }

  beforeAll(async () => {
    const { Pool } = await import('pg')
    pool = new Pool({ connectionString: TEST_DB })
    await clear()
    await pool.query(
      `INSERT INTO artifact_blobs (content_hash, s3_key, content_type, byte_size, first_seen_at) VALUES ($1, $1, 'application/pdf', 1, now())`,
      [PLATFORM],
    )
    await pool.query(
      `INSERT INTO auctions (platform, external_id, country, region, authority, case_number, cancelled)
       VALUES ($1, '1', 'de', 'Sachsen', 'AG Test', '', false)`,
      [PLATFORM],
    )
    vi.mocked(getDb).mockReturnValue(drizzle(pool) as never)
  })

  afterAll(async () => {
    await clear()
    await pool.end()
  })

  it('makes a set that comes back the latest one again', async () => {
    const identity = { platform: PLATFORM, country: 'de', externalId: '1' }
    const documents = [{
      ordinal: 0, kind: 'document' as const, label: 'Gutachten', filename: 'g.pdf', fileId: 'a',
      sourceUrl: 'https://example.test/g.pdf', contentHash: PLATFORM, contentType: 'application/pdf' as const,
    }]

    expect(await archiveDocumentSet(identity, documents, '2026-07-19T00:00:00.000Z')).toMatchObject({ version: 1, changed: true })
    expect(await archiveDocumentSet(identity, [], '2026-07-20T00:00:00.000Z')).toMatchObject({ version: 2, changed: true })
    expect(await archiveDocumentSet(identity, documents, '2026-07-21T00:00:00.000Z')).toMatchObject({ version: 3, changed: true })
    expect(await archiveDocumentSet(identity, documents, '2026-07-22T00:00:00.000Z')).toMatchObject({ version: 3, changed: false })
  })
})
