import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseGbLotPage, parseGbPastPage } from './result'

// Synthetic pages, cut down to the markup the parser reads.
function lotPage({ slug = 'testbranch', id = '1001', ended = '15/12/2026', kind = 'Unconditional' } = {}): string {
  return `<div class="lot-highlights"><ul>
      <li>For Sale By ${kind} Online Auction</li><li>Guide Price* : &#163;65,000</li>
      ${ended ? `<li>Auction Ended ${ended}</li>` : ''}</ul></div>
    <div class="lot-info-panel"><a href="https://www.auctionhouse.co.uk/${slug}" rel="home"><img class="ah-lot-logo"></a></div>
    <div id="viewing-times-container" data-deferred-load="/lot/viewing-times/${id}?returnUrl=x"></div>`
}

function row(id: string, result: string, date = '15/12/2026'): string {
  return `<tr class="fw-normal"><td><a href="https://online.auctionhouse.co.uk/lot/redirect/${id}"><img></a></td>
    <td>1 Test Street</td><td>Auction House Test</td>
    <td class="text-nowrap">
      ${date} 12:05
    </td><td>&#163;30,000</td><td class="text-nowrap">
      ${result}
    </td></tr>`
}

const pastPage = (...rows: string[]) =>
  `<h3>Past online auction results for <span>Auction House Test</span></h3>
   <table><thead><tr><th>Result</th></tr></thead><tbody>${rows.join('')}</tbody></table>`

const final = { state: 'final', currency: 'GBP', rental: false } as const

describe('parseGbLotPage', () => {
  it('reads branch, end date and sale type', () => {
    expect(parseGbLotPage(lotPage(), '1001')).toEqual({ branch: 'testbranch', ended: '2026-12-15', unconditional: true })
    expect(parseGbLotPage(lotPage({ kind: 'Conditional' }), '1001').unconditional).toBe(false)
  })

  it('has no end date while bidding is open', () => {
    expect(parseGbLotPage(lotPage({ ended: '' }), '1001').ended).toBeNull()
  })

  it('rejects another lot and a page that is no lot page', () => {
    expect(() => parseGbLotPage(lotPage({ id: '10011' }), '1001')).toThrow('not the lot page')
    expect(() => parseGbLotPage('<html>Please wait</html>', '1001')).toThrow('not the lot page')
  })
})

describe('parseGbPastPage', () => {
  it('reads id, date and wording of each row', () => {
    expect(parseGbPastPage(pastPage(row('1001', 'Sold for: &pound;70,000'), row('1002', 'No Bids', '08/12/2026')))).toEqual([
      { id: '1001', day: '2026-12-15', result: 'Sold for: £70,000' },
      { id: '1002', day: '2026-12-08', result: 'No Bids' },
    ])
  })

  it('rejects a page without the result table', () => {
    expect(() => parseGbPastPage('<html>moved</html>')).toThrow('not a past auctions page')
  })
})

describe('fetchResult', () => {
  let branch = 0
  // A branch of its own per test: result pages are cached by address.
  function setup(pages: string[], lot: Parameters<typeof lotPage>[0] = {}) {
    const slug = `branch${'x'.repeat(++branch)}`
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      if (url.startsWith('https://online.')) return new Response(lotPage({ slug, ...lot }))
      return new Response(pages[Number(new URL(url).searchParams.get('page')) - 1] ?? pastPage())
    }))
    return urls
  }
  const ref = { externalId: '1001', detailUrl: 'https://online.auctionhouse.co.uk/lot/redirect/1001', day: '2026-12-15' }
  async function run(over: Partial<typeof ref> = {}) {
    vi.useFakeTimers()
    const result = fetchResult({ ...ref, ...over })
    result.catch(() => {})
    await vi.runAllTimersAsync()
    return result
  }

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each([
    ['Sold for: &pound;70,000', 'sold', 70000],
    ['Last Bid: &pound;74,500', 'highest_bid', 74500],
    ['No Bids', 'no_bid', null],
    ['Sold Prior', 'sold', null],
    ['Sold After', 'sold', null],
    ['Withdrawn', 'cancelled', null],
  ])('reads "%s"', async (wording, outcome, price) => {
    setup([pastPage(row('10010', 'No Bids'), row('1001', wording))])
    await expect(run()).resolves.toEqual({ ...final, outcome, price })
  })

  it('calls a conditional sale an award only', async () => {
    setup([pastPage(row('1001', 'Sold for: &pound;70,000'))], { kind: 'Conditional' })
    await expect(run()).resolves.toEqual({ ...final, outcome: 'awarded', price: 70000 })
  })

  it.each([['Postponed'], ['']])('waits on "%s"', async (wording) => {
    setup([pastPage(row('1001', wording))])
    await expect(run()).resolves.toEqual({ state: 'pending' })
  })

  it('throws on a wording it does not know', async () => {
    setup([pastPage(row('1001', 'Under Offer'))])
    await expect(run()).rejects.toThrow('unknown wording')
  })

  it('pages until the lot is found', async () => {
    const urls = setup([pastPage(row('9', 'No Bids', '22/12/2026')), pastPage(row('1001', 'No Bids'))])
    await expect(run()).resolves.toMatchObject({ outcome: 'no_bid' })
    expect(urls).toHaveLength(3)
  })

  it('stops at rows older than the auction', async () => {
    const urls = setup([pastPage(row('9', 'No Bids', '08/12/2026')), pastPage(row('1001', 'No Bids'))])
    await expect(run()).resolves.toEqual({ state: 'pending' })
    expect(urls).toHaveLength(2)
  })

  it('ignores a row of another date of the same lot', async () => {
    setup([pastPage(row('1001', 'No Bids', '22/12/2026'))])
    await expect(run()).resolves.toEqual({ state: 'pending' })
  })

  it.each([['has not ended', ''], ['ended on another day', '22/12/2026']])(
    'reads no list when the lot %s', async (_, ended) => {
      const urls = setup([pastPage(row('1001', 'No Bids'))], { ended })
      await expect(run()).rejects.toThrow('has not ended on the stored day')
      expect(urls).toHaveLength(1)
    })

  it('asks a result page only once for several lots', async () => {
    const urls = setup([pastPage(row('1001', 'No Bids'), row('1002', 'No Bids'))])
    await run()
    vi.mocked(fetch).mockImplementationOnce(async () =>
      new Response(lotPage({ slug: `branch${'x'.repeat(branch)}`, id: '1002' })))
    await expect(run({ externalId: '1002', detailUrl: 'https://online.auctionhouse.co.uk/lot/redirect/1002' }))
      .resolves.toMatchObject({ outcome: 'no_bid' })
    expect(urls).toHaveLength(2)
  })

  it('asks nothing for a room lot', async () => {
    const urls = setup([])
    await expect(run({ detailUrl: 'https://www.auctionhouse.co.uk/london/auction/lot/1001' }))
      .rejects.toThrow('not readable')
    expect(urls).toHaveLength(0)
  })

  it('reports rate limiting as such', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })))
    await expect(run()).rejects.toBeInstanceOf(SourceRateLimitedError)
  })
})
