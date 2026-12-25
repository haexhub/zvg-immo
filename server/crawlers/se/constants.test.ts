import { describe, expect, it } from 'vitest'
import { regionNameForKommun, regionNameForPropertyDesignation } from './constants'

describe('regionNameForKommun', () => {
  it.each([
    ['Krokoms kommun', 'Jämtland'],
    ['Falu kommun', 'Dalarna'],
    ['Region Gotland', 'Gotland'],
    ['Gotlands kommun', 'Gotland'],
    ['Stockholms stad', 'Stockholm'],
    ['Göteborgs Stad', 'Västra Götaland'],
  ])('maps %s to %s', (kommun, region) => {
    expect(regionNameForKommun(kommun)).toBe(region)
  })

  it('returns null for an unknown kommun', () => {
    expect(regionNameForKommun('Test kommun')).toBeNull()
  })
})

describe('regionNameForPropertyDesignation', () => {
  it('reads the Kommun from the designation', () => {
    expect(regionNameForPropertyDesignation('Norrköping Kullerstads-Åby 1:197')).toBe('Östergötland')
    expect(regionNameForPropertyDesignation('Upplands Väsby Testby 1:1')).toBe('Stockholm')
    expect(regionNameForPropertyDesignation(null)).toBeNull()
  })
})
