import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult } from './result'

// Cut-down, synthetic markup in the shape of a /property/ page.
const page = (rows?: string, extra = '') => `
<div class="prop__meta"><span class="prop__meta-item">Closes Dec 10, 2026, 3:00 PM ET</span></div>
${extra}
${rows === undefined ? '' : `<section class="prop-panel prop-results">
  <h2 class="prop-panel__title">Tax Sale Results</h2>
  <dl class="facts-grid">${rows}</dl>
</section>`}`
const fact = (label: string, value: string) => `<div class="fact"><dt>${label}</dt><dd>${value}</dd></div>`
const successful = (amount?: string) => page(
  fact('Result', 'Tax sale successful') + fact('Number of bids', '12') + (amount ? fact('Successful bid amount', amount) : ''),
)

const ref = { externalId: 'x-2026-12-10-03', detailUrl: 'https://www.ontariotaxsales.ca/property/x-2026-12-10-03/' }
const final = { state: 'final', currency: 'CAD', rental: false }
const fetchMock = vi.fn()
const serve = (html: string, status = 200) => fetchMock.mockResolvedValue(new Response(html, { status }))

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('ontariotaxsales result', () => {
  it('reads the successful bid as an award', async () => {
    serve(successful('$62,100.55'))
    await expect(fetchResult(ref)).resolves.toEqual({ ...final, outcome: 'awarded', price: 62100.55 })
    expect(fetchMock.mock.calls[0]![0]).toBe(ref.detailUrl)
  })

  it('keeps an award whose amount is masked', async () => {
    serve(successful('••••••'))
    await expect(fetchResult(ref)).resolves.toEqual({ ...final, outcome: 'awarded', price: null })
  })

  it.each([
    ['No valid tenders or bids received', 'not_sold'],
    ['Tax sale was cancelled', 'cancelled'],
  ])('reads "%s"', async (wording, outcome) => {
    serve(page(fact('Result', wording)))
    await expect(fetchResult(ref)).resolves.toEqual({ ...final, outcome, price: null })
  })

  it('waits for a postponed sale', async () => {
    serve(page(fact('Result', 'Tax sale was postponed')))
    await expect(fetchResult(ref)).resolves.toEqual({ state: 'pending' })
  })

  it.each([
    ['a members-only page', page(undefined, '<section class="prop__gallery is-locked"></section>')],
    ['an open page without a published result', page(undefined, '<nav>Tax Sale Results</nav>')],
  ])('is pending on %s', async (_name, html) => {
    serve(html)
    await expect(fetchResult(ref)).resolves.toEqual({ state: 'pending' })
  })

  it.each([
    ['another page', '<h1>Upcoming tax sales</h1>'],
    ['an unknown wording', page(fact('Result', 'Tax sale under review'))],
    ['a result section without a result', page('')],
    ['an unreadable amount', successful('see municipality')],
    ['a missing amount', successful()],
    ['a result heading in other markup', page(undefined, '<h2 class="prop-panel__title">Tax Sale Results</h2>')],
  ])('throws on %s', async (_name, html) => {
    serve(html)
    await expect(fetchResult(ref)).rejects.toThrow()
  })

  it('rejects the page of a sale on another day', async () => {
    serve(successful('$62,100'))
    await expect(fetchResult({ ...ref, day: '2026-11-10' })).rejects.toThrow('sale of 2026-12-10')
    serve(successful('$62,100'))
    await expect(fetchResult({ ...ref, day: '2026-12-10' })).resolves.toMatchObject({ price: 62100 })
  })

  it('tells rate limiting apart', async () => {
    serve('', 429)
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })

  it('asks only its own property pages', async () => {
    await expect(fetchResult({ ...ref, detailUrl: 'https://example.com/property/x/' })).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
