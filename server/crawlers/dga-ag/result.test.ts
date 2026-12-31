import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Cut-down, synthetic markup in the shape of diia.de's pages.
const endedPage = `<input type="hidden" name="csrfToken" value="abc%2Fdef">
<select name="a_searchData::auctionId__searchSelectAuctionId">
  <option selected value="__all__">Auktionstitel</option>
  <option value="902">Auktion am 03. Dezember 2026</option>
  <option value="901">Auktion am 19. März 2026</option>
</select>`

const lot = (no: number, status: string, price = '', zip = '99999', badge = 'Beendet') => `
<li class="object-list-item">
  <div class="text-sm">${badge}</div>
  <span class="all-copy">902-${String(no).padStart(4, '0')}</span>
  <span class="postal-code">${zip}</span>
  <span class="underline" onclick="Auction.ajaxSection.load({ 'Biethistorie':{} });">${status}</span>
  <span class="bidValue">${price}</span>
</li>`

const pager = `<ol class="paginator"><a onclick="append(Auction.createFormElement('input',{ type:'hidden', name:'sectionsObjectListEnded_estate::pagerOffset', value:20 }))">2</a></ol>`

const pageOne = `<input type="hidden" name="csrfToken" value="abc%2Fdef">
<ol>
${lot(1, '1 Gebot - Zugeschlagen', '<span class="currency">3.000 EUR</span> <span>Höchstgebot</span>')}
${lot(2, 'Ohne Gebot')}
${lot(3, 'Neu freigegeben')}
${lot(4, 'Zurückgestellt')}
${lot(5, '2 Gebote - Zugeschlagen')}
${lot(6, 'Ohne Gebot', '', '99999', '')}
</ol>${pager}`

const pageTwo = `<ol>${lot(21, '24 Gebote - Zugeschlagen', '<span class="currency">12.600 EUR</span> <span>Höchstgebot</span>')}</ol>${pager}`

const fetchMock = vi.fn()

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes('page=objectListEnded')) return new Response(endedPage)
    if (init?.method === 'POST') return new Response(pageTwo)
    return new Response(pageOne, { headers: { 'set-cookie': 'auSessionId=s1; path=/' } })
  })
})
afterEach(() => vi.unstubAllGlobals())

async function read(no: number, over: Record<string, string | null> = {}) {
  const { fetchResult } = await import('./result')
  return fetchResult({
    externalId: `I26-23-${String(no).padStart(3, '0')}`,
    detailUrl: 'https://diia.de/?thema=bridge',
    day: '2026-12-03',
    address: 'Musterweg 1, 99999 Musterdorf',
    ...over,
  })
}

const final = { state: 'final', currency: 'EUR', rental: false }

describe('dga-ag results', () => {
  it('reads an award with its price', async () => {
    expect(await read(1)).toEqual({ ...final, outcome: 'awarded', price: 3000 })
  })

  it('reads a lot without bids', async () => {
    expect(await read(2)).toEqual({ ...final, outcome: 'no_bid', price: null })
  })

  it('keeps a re-released lot open', async () => {
    expect(await read(3)).toEqual({ state: 'pending' })
  })

  it('reads lots of further pages with the session of the first', async () => {
    expect(await read(21)).toEqual({ ...final, outcome: 'awarded', price: 12600 })
    const [, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!
    expect(init.headers.Cookie).toBe('auSessionId=s1')
    expect(String(init.body)).toContain('csrfToken=abc%2Fdef')
    expect(String(init.body)).toContain('pagerOffset=20')
  })

  it('asks for the pages of one auction once', async () => {
    const { fetchResult } = await import('./result')
    for (const externalId of ['I26-23-001', 'I26-23-002']) {
      await fetchResult({ externalId, detailUrl: '', day: '2026-12-03', address: '99999 Musterdorf' })
    }
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['an unknown wording', 4, {}],
    ['an award without a price', 5, {}],
    ['a lot that has not ended', 6, {}],
    ['a lot missing from the list', 7, {}],
    ['another postcode', 1, { address: '11111 Anderswo' }],
    ['no postcode', 1, { address: null }],
    ['a day without a listed auction', 1, { day: '2026-12-04' }],
    ['no day', 1, { day: null }],
    ['a lot of another auction house', 1, { externalId: 'D26-04-001' }],
  ])('fails on %s', async (_name, no, over) => {
    await expect(read(no, over)).rejects.toThrow('diia.de result')
  })

  it('stops at a rate limit', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 429 }))
    await expect(read(1)).rejects.toMatchObject({ name: 'SourceRateLimitedError' })
  })
})
