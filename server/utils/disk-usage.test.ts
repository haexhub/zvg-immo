import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { getPool } from './db'
import { readDiskBreakdown } from './disk-usage'

vi.mock('./db', () => ({ getPool: vi.fn() }))

describe('readDiskBreakdown', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'disk-usage-'))
    await mkdir(join(dir, 'images'))
    await writeFile(join(dir, 'images', 'a'), Buffer.alloc(20_000, 1))
  })
  afterAll(async () => { await rm(dir, { recursive: true, force: true }) })

  it('keeps the other parts when one source fails', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('storage.objects')) throw new Error('permission denied')
      if (sql.includes('pg_database_size')) return { rows: [{ bytes: '500' }] }
      return { rows: [{ name: 'osm_local_elements', bytes: '400' }] }
    })
    vi.mocked(getPool).mockReturnValue({ query } as never)

    const breakdown = await readDiskBreakdown(dir, 'images', 'archive')

    expect(breakdown).toMatchObject({ photos: null, database: 500, tables: [{ name: 'osm_local_elements', bytes: 400 }] })
    expect(breakdown.cache).toBeGreaterThanOrEqual(20_000)
  })

  it('measures photos and raw archive as separate buckets', async () => {
    const sizes: Record<string, string> = { images: '66', archive: '92' }
    const query = vi.fn(async (sql: string, params: string[] = []) =>
      ({ rows: sql.includes('storage.objects') ? [{ bytes: sizes[params[0]!] }] : [] }))
    vi.mocked(getPool).mockReturnValue({ query } as never)

    expect(await readDiskBreakdown(dir, 'images', 'archive')).toMatchObject({ photos: 66, rawArchive: 92 })
    expect(await readDiskBreakdown(dir, 'images', null)).toMatchObject({ photos: 66, rawArchive: 0 })
  })
})
