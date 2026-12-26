import { describe, expect, it } from 'vitest'
import { buildLocationContext } from './osm-location-context-builder'

describe('buildLocationContext map features', () => {
  it('keeps shops and schools on the map where road segments alone exceed its limit', () => {
    const roads = Array.from({ length: 200 }, (_, i) => (
      { type: 'way' as const, id: 100 + i, center: { lat: 52 + (i + 1) * 0.00001, lon: 13 }, tags: { highway: 'primary' } }))
    const { mapFeatures } = buildLocationContext({ lat: 52, lng: 13 }, [
      ...roads,
      { type: 'node', id: 1, lat: 52.01, lon: 13, tags: { shop: 'supermarket' } },
      { type: 'node', id: 2, lat: 52.012, lon: 13, tags: { shop: 'supermarket' } },
      { type: 'node', id: 3, lat: 52.011, lon: 13, tags: { amenity: 'school' } },
    ], '2026-07-26T00:00:00.000Z')

    expect(mapFeatures).toHaveLength(120)
    expect(mapFeatures.filter((feature) => feature.kind === 'groceries').map((feature) => feature.osmId)).toEqual([1, 2])
    expect(mapFeatures.filter((feature) => feature.kind === 'school')).toHaveLength(1)
    // The remaining places go to the nearest roads.
    expect(mapFeatures.filter((feature) => feature.kind === 'major_road').map((feature) => feature.osmId)).toContain(100)
  })
})
