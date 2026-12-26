import { describe, expect, it } from 'vitest'
import type { LocationMapFeature, LocationMapFeatureKind } from '~/types/auction'
import { groupMapFeatures } from './detail-map-layers'

function feature(kind: LocationMapFeatureKind, osmId = 1): LocationMapFeature {
  return { kind, name: null, lat: 53, lng: 9, distanceMeters: 100, osmType: 'node', osmId }
}

describe('groupMapFeatures', () => {
  it('opens with everyday places and keeps burdens switched off', () => {
    const groups = groupMapFeatures([feature('major_road'), feature('industry'), feature('rail'), feature('groceries')])
    expect(groups.map((g) => [g.id, g.initiallyVisible])).toEqual([
      ['shopping', true],
      ['transport', true],
      ['roads', false],
      ['industry', false],
    ])
  })

  it('opens with industry and aviation when no everyday place is known, never with roads', () => {
    const groups = groupMapFeatures([feature('major_road'), feature('commercial'), feature('runway')])
    expect(groups.map((g) => [g.id, g.initiallyVisible])).toEqual([['roads', false], ['industry', true], ['aviation', true]])
  })

  it('lists only the kinds that occur', () => {
    const [health] = groupMapFeatures([feature('hospital', 1), feature('hospital', 2)])
    expect(health?.presentKinds).toEqual(['hospital'])
    expect(health?.features).toHaveLength(2)
  })

  it('returns nothing without places', () => {
    expect(groupMapFeatures([])).toEqual([])
  })
})
