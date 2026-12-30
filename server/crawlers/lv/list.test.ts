import { afterEach, describe, expect, it, vi } from 'vitest'
import { deriveMarketValuesEur } from '~/server/utils/exchange-rate'
import { fetchAllListings } from './list'

const ROW = (uuid: string) => `<tr>
  <td class="__type">Nekustamais īpašums</td>
  <td class="auction-list-address"><a href="/izsole/${uuid}">Rīga</a></td>
  <td class="__state">Notiek</td>
</tr>`
const page = (uuid: string) => `<table class="auction-list"><tbody>${ROW(uuid)}</tbody></table>`

function stub(responses: Response[]): void {
  const queue = [...responses]
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? new Response(null, { status: 303, headers: { 'Set-Cookie': 'ci_session=abc; path=/' } })
      : queue.shift() ?? new Response(page('00000000-0000-0000-0000-000000000001')),
  ))
}

describe('fetchAllListings', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('marks the crawl incomplete when a follow-up page fails', async () => {
    stub([new Response(page('00000000-0000-0000-0000-000000000001')), new Response('', { status: 502 })])
    const result = await fetchAllListings('lv-eizsoles')
    expect(result.auctions).toHaveLength(1)
    expect(result.complete).toBe(false)
  })

  it('reports a crawl that ends on a repeated (clamped) page as complete', async () => {
    stub([new Response(page('00000000-0000-0000-0000-000000000001'))])
    const result = await fetchAllListings('lv-eizsoles')
    expect(result).toMatchObject({ total: 1, complete: true })
  })

  it('reports a walk cut off by the page cap as incomplete', async () => {
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Response(null, { status: 303, headers: { 'Set-Cookie': 'ci_session=abc; path=/' } })
        : new Response(page(`00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`)),
    ))
    const result = await fetchAllListings('lv-eizsoles')
    expect(result.complete).toBe(false)
  })

  it('throws when the first page fails', async () => {
    stub([new Response('', { status: 503 })])
    await expect(fetchAllListings('lv-eizsoles')).rejects.toThrow(/503/)
  })

  it('does not count the portal placeholder image as a photo', async () => {
    stub([new Response(page('00000000-0000-0000-0000-000000000001').replace(
      '<td class="__state">',
      '<td><img class="thumb" src="https://izsoles.ta.gov.lv/static/assets/images/thumb-placeholder.png"></td><td class="__state">',
    ))])
    const [auction] = (await fetchAllListings('lv-eizsoles')).auctions
    expect(auction).toMatchObject({ thumbnailUrl: null, photoCount: 0 })
  })

  it('keeps the valuation through the EUR derivation of a crawl', async () => {
    stub([new Response(page('00000000-0000-0000-0000-000000000001').replace(
      '<td class="__state">',
      '<td class="number">€ 7 700.00</td><td class="number __start_price">€ 5 775.00</td><td class="__state">',
    ))])
    const { auctions } = await fetchAllListings('lv-eizsoles')
    await deriveMarketValuesEur(auctions)
    expect(auctions[0]).toMatchObject({ marketValue: 7700, marketValueEur: 7700, startingBid: 5775 })
  })
})
