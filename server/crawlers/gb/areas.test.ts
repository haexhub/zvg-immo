import { describe, expect, it } from 'vitest'
import { parseGbAreas } from './areas'

describe('parseGbAreas', () => {
  it('reads the floor area of a home in sq m or sq ft', () => {
    expect(parseGbAreas('The total approximate floor area, taken from the EPC is 118m2 and the rating is D.', 'Semi-Detached House').living).toBe(118)
    expect(parseGbAreas('Via a communal stair, it extends to approximately 51 sq m (534 sq ft).', '2 Bed Flat').living).toBe(51)
    expect(parseGbAreas('The accommodation extends to approximately 1,200 sq ft.', 'Detached House').living).toBe(111)
  })

  it('reads "living space" and "acres of land" phrasings', () => {
    expect(parseGbAreas('It offers approximately 560 sq. ft. of living space.', 'Flat').living).toBe(52)
    expect(parseGbAreas('Set within approximately 4.5 acres of land.', 'Cottage').land).toBe(18211)
  })

  it('ignores the floor area of a commercial lot', () => {
    expect(parseGbAreas('The property extends to approximately 130 sq m.', 'Retail').living).toBeNull()
  })

  it('converts land in acres and hectares', () => {
    expect(parseGbAreas('An extensive landholding extending to approximately 84 acres (34 hectares).', 'Land').land).toBe(339936)
    expect(parseGbAreas('Occupying a 0.25 acre plot.', 'Detached House').land).toBe(1012)
  })

  it('stays empty when several areas are named', () => {
    const text = 'Plot A: land extending to 2 acres. Plot B: land extending to 3 acres.'
    expect(parseGbAreas(text, 'Land')).toEqual({ living: null, land: null })
  })
})
