import { describe, expect, it } from 'vitest'
import { parseHrResult } from './result'
import { hrDetailPage } from './test-fixtures'

const AFTER = '2026-02-01T00:00:00'
const final = { state: 'final', currency: 'EUR', rental: false }

describe('parseHrResult', () => {
  it('reports the highest bid as awarded, never as sold', () => {
    expect(parseHrResult(hrDetailPage({ highestBid: '1.032.400,00 EUR' }), AFTER))
      .toEqual({ ...final, outcome: 'awarded', price: 1032400 })
  })

  it('reports no bid when the ended auction states 0,00', () => {
    expect(parseHrResult(hrDetailPage(), AFTER)).toEqual({ ...final, outcome: 'no_bid', price: null })
  })

  it.each(['odgođen', 'prekinut', 'obustavljen'])('reports cancelled when the procedure was %s', (word) => {
    const html = hrDetailPage({ note: `- Postupak je ${word} do donošenja odluke.` })
    expect(parseHrResult(html, AFTER)).toEqual({ ...final, outcome: 'cancelled', price: null })
  })

  it('waits until the bidding window has closed', () => {
    expect(parseHrResult(hrDetailPage(), '2026-01-28T11:00:00')).toEqual({ state: 'pending' })
  })

  it('throws on a page without the bid field', () => {
    expect(() => parseHrResult(hrDetailPage({ highestBid: null }), AFTER)).toThrow(/not a lot page/)
  })
})
