import { describe, expect, it } from 'vitest'
import { provisionalNoteKey, resultLabelKey, surchargePercent } from './auction-result'
import de from '~/i18n/locales/de.json'
import en from '~/i18n/locales/en.json'

describe('provisionalNoteKey', () => {
  it('says what can still change', () => {
    expect(provisionalNoteKey('awarded')).toBe('objektDetail.result.provisionalBid')
    expect(provisionalNoteKey('no_bid_hearing')).toBe('objektDetail.result.provisionalOffers')
    for (const locale of [de, en]) {
      expect(locale.objektDetail.result.provisionalBid).toBeTruthy()
      expect(locale.objektDetail.result.provisionalOffers).toBeTruthy()
    }
    expect(de.objektDetail.result.no_bid_hearing).toBe('Im Termin kein Gebot')
    expect(en.objektDetail.result.no_bid_hearing).toBe('No bids at the hearing')
  })
})

describe('resultLabelKey', () => {
  it('names the outcome', () => {
    expect(resultLabelKey('no_bid', false)).toBe('objektDetail.result.no_bid')
    expect(resultLabelKey('not_sold', false)).toBe('objektDetail.result.not_sold')
    expect(de.objektDetail.result.not_sold).toBe('Nicht verkauft')
    expect(en.objektDetail.result.not_sold).toBe('Not sold')
  })

  it('says rent where the amount is a rent', () => {
    expect(resultLabelKey('awarded', true)).toBe('objektDetail.result.awardedRental')
    expect(resultLabelKey('bid_not_sold', true)).toBe('objektDetail.result.bid_not_soldRental')
    expect(resultLabelKey('cancelled', true)).toBe('objektDetail.result.cancelled')
  })
})

describe('surchargePercent', () => {
  it('compares the price with the starting bid', () => {
    expect(surchargePercent(150, 100, false)).toBe(50)
    expect(surchargePercent(80, 100, false)).toBeCloseTo(-20)
  })

  it('has nothing to compare without both amounts', () => {
    expect(surchargePercent(null, 100, false)).toBeNull()
    expect(surchargePercent(150, null, false)).toBeNull()
    expect(surchargePercent(150, 0, false)).toBeNull()
    expect(surchargePercent(0, 100, false)).toBeNull()
  })

  it('does not compare a rent with its starting price', () => {
    expect(surchargePercent(150, 100, true)).toBeNull()
  })

  it('does not compare a price that includes VAT or extra charges', () => {
    expect(surchargePercent(121, 100, false, true)).toBeNull()
  })

  // Crawlers drop the cents of starting prices, so these would show the rounding.
  it('shows nothing where the rounded starting price decides the figure', () => {
    expect(surchargePercent(100.4, 100, false)).toBeNull()
    expect(surchargePercent(99.6, 100, false)).toBeNull()
    expect(surchargePercent(99.9, 99, false)).toBeNull()
    expect(surchargePercent(99.5, 100, false)).toBeNull()
  })
})
