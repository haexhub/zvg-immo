import { describe, expect, it } from 'vitest'
import { parseSkSearch } from './search'
import { skSearchPage } from './test-fixtures'

describe('parseSkSearch', () => {
  it('reads id, notice type and auction day of each row, skipping the pager', () => {
    expect(parseSkSearch(skSearchPage([{ id: 'ab12', type: 'Oznámenie o upustení od dražby', date: '12.01.2027' }])))
      .toEqual([{ id: 'ab12', type: 'Oznámenie o upustení od dražby', date: '2027-01-12' }])
  })

  it('returns nothing for a page past the last result', () => {
    expect(parseSkSearch(skSearchPage([]))).toEqual([])
  })

  it('throws on a page without the result table', () => {
    expect(() => parseSkSearch('<html><body>Údržba</body></html>')).toThrow(/not a search page/)
  })
})
