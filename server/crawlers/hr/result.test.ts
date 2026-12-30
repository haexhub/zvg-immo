import { describe, expect, it } from 'vitest'
import { parseHrResult } from './result'
import { hrDetailPage } from './test-fixtures'

const ID = '57266'
const AFTER = '2026-02-01T00:00:00'
const final = { state: 'final', currency: 'EUR', rental: false }

describe('parseHrResult', () => {
  it('reports the highest bid as awarded, never as sold', () => {
    expect(parseHrResult(hrDetailPage({ highestBid: '1.032.400,00 EUR' }), ID, AFTER))
      .toEqual({ ...final, outcome: 'awarded', price: 1032400 })
  })

  it('reports no bid when the ended auction states 0,00', () => {
    expect(parseHrResult(hrDetailPage(), ID, AFTER)).toEqual({ ...final, outcome: 'no_bid', price: null })
  })

  it.each(['odgođen', 'prekinut', 'obustavljen'])('reports cancelled when the procedure was %s', (word) => {
    const html = hrDetailPage({ note: `- Postupak je ${word} do donošenja odluke.` })
    expect(parseHrResult(html, ID, AFTER)).toEqual({ ...final, outcome: 'cancelled', price: null })
  })

  it('waits until the bidding window has closed', () => {
    expect(parseHrResult(hrDetailPage(), ID, '2026-01-28T11:00:00')).toEqual({ state: 'pending' })
  })

  it('takes nothing from a page that moved on to the next round of the same property', () => {
    const html = hrDetailPage({ id: '60001', highestBid: '21.720,00 EUR' })
    expect(parseHrResult(html, ID, AFTER)).toEqual({ state: 'pending' })
  })

  it('throws on a page without the bid field', () => {
    expect(() => parseHrResult(hrDetailPage({ highestBid: null }), ID, AFTER)).toThrow(/not a lot page/)
  })
})
