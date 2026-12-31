import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAllListings } from './list'
import { SK_LIMIT_PAGE, skNoticePage, skSearchPage } from './test-fixtures'

const NOW = new Date('2026-12-30T09:00:00Z')

function stubRegister(pages: string[], notices: Record<string, string>) {
  const fetch = vi.fn(async (url: string) => {
    const id = /drazba\?actId=(\w+)/.exec(url)?.[1]
    if (id) return new Response(notices[id] ?? 'missing', { status: notices[id] ? 200 : 404 })
    const start = Number(new URL(url).searchParams.get('start') ?? 0)
    return new Response(pages[start] ?? skSearchPage([]))
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('fetchAllListings', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists announced and repeated property auctions from today on', async () => {
    const fetch = stubRegister(
      [skSearchPage([{ id: 'a1' }, { id: 'a2', type: 'Oznámenie o konaní opakovanej dražby' }]), skSearchPage([{ id: 'a2', type: 'Oznámenie o konaní opakovanej dražby' }, { id: 'a3' }])],
      { a1: skNoticePage(), a2: skNoticePage({ number: '2/2026' }), a3: skNoticePage({ subject: 'Hnuteľná vec' }) },
    )

    const auctions = await fetchAllListings(NOW, new Map())

    expect(fetch.mock.calls[0]![0]).toBe('https://www.notar.sk/drazby/?auctionDateFrom=2026-12-30&auction-search=1')
    expect(auctions.map((a) => a.externalId)).toEqual(['a1', 'a2'])
    expect(auctions[0]).toMatchObject({
      platform: 'sk-notar',
      country: 'sk',
      title: 'Nehnuteľnosť',
      caseNumber: '1417/2026',
      auctionDateIso: '2026-12-30T11:00:00',
      marketValue: null,
      detailUrl: 'https://www.notar.sk/drazby/drazba?actId=a1',
      attachments: [{ kind: 'announcement', filename: 'Oznamenie o drazbe.pdf' }],
    })
  })

  it.each([
    'Oznámenie o upustení od dražby',
    'Oznámenie o zmarení dražby',
    'Oznámenie o neplatnosti dražby',
  ])('leaves out the auction a "%s" refers to', async (type) => {
    stubRegister([skSearchPage([{ id: 'a1' }, { id: 'x1', type }])], { a1: skNoticePage(), x1: skNoticePage({ type, related: ['a1'] }) })
    expect(await fetchAllListings(NOW, new Map())).toEqual([])
  })

  it('loads each notice page once', async () => {
    const fetch = stubRegister([skSearchPage([{ id: 'a1' }])], { a1: skNoticePage() })
    const known = new Map()

    await fetchAllListings(NOW, known)
    const again = await fetchAllListings(NOW, known)

    expect(again).toHaveLength(1)
    expect(fetch.mock.calls.filter(([url]) => url.includes('actId=a1'))).toHaveLength(1)
  })

  it('fails rather than returning a partial list when the limit hits', async () => {
    stubRegister([skSearchPage([{ id: 'a1' }])], { a1: SK_LIMIT_PAGE })
    vi.useFakeTimers()
    const listing = expect(fetchAllListings(NOW, new Map())).rejects.toThrow(/limit/)
    await vi.runAllTimersAsync()
    await listing
    vi.useRealTimers()
  })
})
