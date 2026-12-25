import { describe, expect, it } from 'vitest'
import { parseBaFacts, parseBaTime } from './facts'

// Sale orders trimmed from live announcements, names removed.
describe('parseBaFacts', () => {
  it('reads a flat with its rooms', () => {
    const text = 'u naravi dvosoban stan površine 60 m2 u kome je izvršenik upisan sa dijelom 1/1'
    expect(parseBaFacts(text)).toEqual({ title: 'Stan', livingAreaSqm: 60, landAreaSqm: null, rooms: 2 })
  })

  it('takes a stated parcel total, not the footprint of the house', () => {
    const text =
      'k.č. 4133/1 „OKUĆNICA“ ukupne površine 577m², u naravi stambena zgrada površine 77m², dvorište površine 500m²'
    expect(parseBaFacts(text)).toEqual({ title: 'Kuća', livingAreaSqm: null, landAreaSqm: 577, rooms: null })
  })

  it('reads a lone piece of land', () => {
    expect(parseBaFacts('k.č. 864, njiva 2 kl. površine 4.256 m 2').landAreaSqm).toBe(4256)
  })

  it('claims no area for a share or for several parcels without a total', () => {
    expect(parseBaFacts('njiva površine 512 m2 sa dijelom od 1/2').landAreaSqm).toBeNull()
    expect(parseBaFacts('njiva površine 512 m2 i šuma površine 306 m2').landAreaSqm).toBeNull()
  })
})

describe('parseBaTime', () => {
  it('finds the hearing time next to the sale date', () => {
    const text = 'Ročište će se održati dana 18.03.2027. godine u 08,30 časova, u zgradi suda.'
    expect(parseBaTime(text, '18.03.2027')).toBe('08:30')
    expect(parseBaTime(text, '19.03.2027')).toBeNull()
  })
})
