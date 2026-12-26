import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getPool } from '../utils/db'
import { imagePublicUrl, imagesBucketConfigured, uploadImage } from '../utils/image-storage'

vi.mock('../utils/db', () => ({ getPool: vi.fn() }))
vi.mock('../utils/image-storage', () => ({
  imagePublicUrl: vi.fn(() => 'https://bucket.test/probe'),
  imagesBucketConfigured: vi.fn(() => true),
  uploadImage: vi.fn(async () => true),
}))

vi.stubGlobal('defineTask', (def: unknown) => def)

// The task walks the whole image cache and deletes what it uploaded, so every
// test gets a cache of its own instead of the developer's. The task resolves the
// directory from process.cwd() at module load, which works because each test
// imports it afresh (see resetModules below).
const PLATFORM = 'test-offload-images'
let root: string
const imagesDir = () => join(root, '.cache_zvg', 'images')

async function seedImage(externalId: string, name: string, bytes = 'x'): Promise<void> {
  const dir = join(imagesDir(), PLATFORM, externalId)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, name), bytes)
}

async function remaining(externalId: string): Promise<string[]> {
  return await readdir(join(imagesDir(), PLATFORM, externalId)).catch(() => [])
}

/** `rows` = auctions in the serving table, `endedRows` = those past the cutoff. */
function poolReturning(
  rows: Array<{ platform: string; external_id: string }>,
  endedRows = rows,
) {
  return {
    query: vi.fn(async (sql: string) => ({
      rows: sql.includes('auction_date_iso <') ? endedRows : rows,
    })),
  }
}

function auction(externalId: string) {
  return { platform: PLATFORM, external_id: externalId }
}

// clearAllMocks() clears calls but keeps implementations, so a mockReturnValue
// from one test would otherwise leak into the next.
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'offload-images-'))
  vi.spyOn(process, 'cwd').mockReturnValue(root)
  vi.mocked(imagesBucketConfigured).mockReturnValue(true)
  vi.mocked(uploadImage).mockResolvedValue(true)
})

afterEach(async () => {
  vi.mocked(process.cwd).mockRestore()
  await rm(root, { recursive: true, force: true })
  vi.resetModules()
  vi.clearAllMocks()
})

describe('runOffloadImages', () => {
  it('refuses to delete anything while no images bucket is configured', async () => {
    // The local file is the only copy in that case — this guard is the whole
    // reason the task is safe to schedule.
    vi.mocked(imagesBucketConfigured).mockReturnValue(false)
    vi.mocked(getPool).mockReturnValue(poolReturning([auction('42')]) as never)
    await seedImage('42', 'aabbccdd.jpg')
    const { runOffloadImages } = await import('./offload-images')

    const result = await runOffloadImages()

    expect(result.removed).toBe(0)
    expect(uploadImage).not.toHaveBeenCalled()
    expect(await remaining('42')).toEqual(['aabbccdd.jpg'])
  })

  it('is a no-op without a database instead of treating every auction as orphaned', async () => {
    vi.mocked(getPool).mockReturnValue(null)
    await seedImage('42', 'aabbccdd.jpg')
    const { runOffloadImages } = await import('./offload-images')

    const result = await runOffloadImages()

    expect(result.removed).toBe(0)
    expect(uploadImage).not.toHaveBeenCalled()
    expect(await remaining('42')).toEqual(['aabbccdd.jpg'])
  })

  it('uploads then removes the local photos of an ended auction', async () => {
    vi.mocked(getPool).mockReturnValue(poolReturning([auction('42')]) as never)
    await seedImage('42', 'aabbccdd.jpg', 'photo-bytes')
    const { runOffloadImages } = await import('./offload-images')

    const result = await runOffloadImages()

    expect(uploadImage).toHaveBeenCalledWith(expect.any(Buffer), `${PLATFORM}/42/aabbccdd.jpg`)
    expect(result).toMatchObject({ uploaded: 1, removed: 1, failed: 0 })
    expect(result.freedBytes).toBe('photo-bytes'.length)
    expect(await remaining('42')).toEqual([])
    // The emptied auction directory goes too, so later runs stop revisiting it.
    expect(await readdir(join(imagesDir(), PLATFORM))).not.toContain('42')
  })

  it('keeps the local file when the upload was not confirmed', async () => {
    vi.mocked(getPool).mockReturnValue(poolReturning([auction('42')]) as never)
    vi.mocked(uploadImage).mockResolvedValue(false)
    await seedImage('42', 'aabbccdd.jpg')
    const { runOffloadImages } = await import('./offload-images')

    const result = await runOffloadImages()

    expect(result).toMatchObject({ uploaded: 0, removed: 0, failed: 1 })
    expect(await remaining('42')).toEqual(['aabbccdd.jpg'])
  })

  it('leaves a still-running auction alone', async () => {
    // Known to the serving table, but not past the offload cutoff.
    vi.mocked(getPool).mockReturnValue(poolReturning([auction('42')], []) as never)
    await seedImage('42', 'aabbccdd.jpg')
    const { runOffloadImages } = await import('./offload-images')

    const result = await runOffloadImages()

    expect(result.removed).toBe(0)
    expect(await remaining('42')).toEqual(['aabbccdd.jpg'])
  })

  it('counts an auction as ended seven days after its date, or unseen for fourteen without one', async () => {
    const pool = poolReturning([auction('42')], [])
    vi.mocked(getPool).mockReturnValue(pool as never)
    const { runOffloadImages } = await import('./offload-images')

    const before = Date.now()
    await runOffloadImages()
    const after = Date.now()

    const call = (pool.query.mock.calls as unknown as Array<[string, string[]?]>)
      .find(([sql]) => sql.includes('auction_date_iso <'))
    expect(call?.[0]).toMatch(/auction_date_iso IS NULL AND COALESCE\(last_seen_at, first_seen_at\) < \$2/)
    for (const [index, days] of [[0, 7], [1, 14]] as const) {
      const cutoff = Date.parse(call?.[1]?.[index] ?? '')
      const age = days * 24 * 60 * 60 * 1000
      expect(cutoff).toBeGreaterThanOrEqual(before - age)
      expect(cutoff).toBeLessThanOrEqual(after - age)
    }
  })

  it('names the reason it is inactive, so a zero run is not mistaken for a healthy one', async () => {
    vi.mocked(imagesBucketConfigured).mockReturnValue(false)
    vi.mocked(getPool).mockReturnValue(poolReturning([auction('42')]) as never)
    const { offloadInactiveReason } = await import('./offload-images')

    expect(offloadInactiveReason()).toContain('NUXT_IMAGES_BUCKET')

    vi.mocked(imagesBucketConfigured).mockReturnValue(true)
    vi.mocked(imagePublicUrl).mockReturnValueOnce(null)
    expect(offloadInactiveReason()).toContain('NUXT_PUBLIC_SUPABASE_URL')

    vi.mocked(getPool).mockReturnValue(null)
    expect(offloadInactiveReason()).toContain('keine Datenbank')

    vi.mocked(getPool).mockReturnValue(poolReturning([auction('42')]) as never)
    expect(offloadInactiveReason()).toBeNull()
  })

  it('refuses to offload when the serving table returns zero rows, instead of treating everything as orphaned', async () => {
    // A reachable pool with an empty auctions table (fresh restore, wrong DB,
    // pending migration) must not look identical to "everything is orphaned" —
    // that would wipe active auctions' photos too.
    vi.mocked(getPool).mockReturnValue(poolReturning([], []) as never)
    await seedImage('42', 'aabbccdd.jpg')
    const { runOffloadImages } = await import('./offload-images')

    const result = await runOffloadImages()

    expect(result.removed).toBe(0)
    expect(uploadImage).not.toHaveBeenCalled()
    expect(result.warning).toContain('0 Einträge')
    expect(await remaining('42')).toEqual(['aabbccdd.jpg'])
  })

  it('offloads photos of an auction the serving table no longer knows', async () => {
    // Orphaned cache: it can never be served from disk again, so the date is moot.
    vi.mocked(getPool).mockReturnValue(poolReturning([auction('42')], []) as never)
    await seedImage('999', 'aabbccdd.jpg')
    const { runOffloadImages } = await import('./offload-images')

    const result = await runOffloadImages()

    expect(result).toMatchObject({ uploaded: 1, removed: 1, auctionsOffloaded: 1 })
    expect(await remaining('999')).toEqual([])
  })
})
