import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAllListings } from './list'
import { repesEntry } from './test-fixtures'
import type { RepesEntry } from './entry'

const NOW = new Date('2026-12-31T09:00:00Z')

function stubRegister(far: RepesEntry[][], close: RepesEntry[][], total: number) {
  const fetch = vi.fn(async (url: string) => {
    const u = new URL(url)
    const pages = u.searchParams.get('sortParams') === 'DATE_FAR' ? far : close
    return Response.json({ totalCount: total, entries: pages[Number(u.searchParams.get('page'))] ?? [] })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('fetchAllListings', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('joins two orderings, since pages overlap and skip, and keeps upcoming property', async () => {
    const a = repesEntry({ id: 'a' })
    const b = repesEntry({ id: 'b' })
    const car = repesEntry({ id: 'c', type: 'AMA' })
    const past = repesEntry({ id: 'd', date: '2026-09-18T21:00' })
    stubRegister([[a, car], [a, past]], [[past, b], [car, a]], 4)
    const { auctions, complete } = await fetchAllListings(NOW)
    expect(auctions.map((x) => x.externalId).sort()).toEqual(['ASG01_1-a', 'ASG01_1-b'])
    expect(complete).toBe(true)
  })

  it('is incomplete when too many entries stay unseen', async () => {
    stubRegister([[repesEntry()]], [[repesEntry()]], 10)
    expect((await fetchAllListings(NOW)).complete).toBe(false)
  })

  it('fails when a page cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 400 })))
    await expect(fetchAllListings(NOW)).rejects.toThrow(/400/)
  })
})
