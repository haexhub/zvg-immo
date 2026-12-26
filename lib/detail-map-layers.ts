import type { LocationMapFeature, LocationMapFeatureKind } from '~/types/auction'

/** Topics of the detail map's layer panel, in display order. */
export const DETAIL_MAP_TOPICS = ['everyday', 'burden', 'hazards', 'plot', 'tourism'] as const
export type DetailMapTopic = (typeof DETAIL_MAP_TOPICS)[number]

interface FeatureLayerDef {
  id: string
  topic: DetailMapTopic
  labelKey: string
  /** The first kind lends the layer its icon in the panel. */
  kinds: LocationMapFeatureKind[]
}

export const FEATURE_LAYERS: FeatureLayerDef[] = [
  { id: 'shopping', topic: 'everyday', labelKey: 'objektDetail.mapLayerShopping', kinds: ['groceries'] },
  { id: 'transport', topic: 'everyday', labelKey: 'objektDetail.mapLayerTransport', kinds: ['public_transport', 'rail', 'ferry'] },
  { id: 'education', topic: 'everyday', labelKey: 'objektDetail.mapLayerEducation', kinds: ['school', 'childcare', 'university'] },
  { id: 'health', topic: 'everyday', labelKey: 'objektDetail.mapLayerHealth', kinds: ['healthcare', 'pharmacy', 'hospital'] },
  { id: 'food', topic: 'everyday', labelKey: 'objektDetail.mapLayerRestaurantsCafes', kinds: ['restaurant', 'cafe'] },
  { id: 'leisure', topic: 'everyday', labelKey: 'objektDetail.mapLayerLeisure', kinds: ['recreation', 'leisure'] },
  { id: 'roads', topic: 'burden', labelKey: 'objektDetail.mapLayerRoads', kinds: ['major_road'] },
  { id: 'industry', topic: 'burden', labelKey: 'objektDetail.mapLayerIndustry', kinds: ['industry', 'commercial'] },
  { id: 'aviation', topic: 'burden', labelKey: 'objektDetail.mapLayerAviation', kinds: ['airport', 'runway', 'helipad'] },
]

export interface FeatureLayerGroup extends FeatureLayerDef {
  features: LocationMapFeature[]
  /** Kinds that really occur, in the order of the definition. */
  presentKinds: LocationMapFeatureKind[]
  initiallyVisible: boolean
}

/**
 * Sorts the places around a property into the layers of the panel; layers
 * without a place are left out. Everyday places start visible. Where none are
 * known, the burdens start visible instead. Roads never do: dozens of points
 * would bury the rest.
 */
export function groupMapFeatures(features: LocationMapFeature[]): FeatureLayerGroup[] {
  const groups = FEATURE_LAYERS
    .map((def) => {
      const own = features.filter((feature) => def.kinds.includes(feature.kind))
      return { ...def, features: own, presentKinds: def.kinds.filter((kind) => own.some((feature) => feature.kind === kind)) }
    })
    .filter((group) => group.features.length > 0)
  const hasEveryday = groups.some((group) => group.topic === 'everyday')
  return groups.map((group) => ({
    ...group,
    initiallyVisible: hasEveryday ? group.topic === 'everyday' : group.topic === 'burden' && group.id !== 'roads',
  }))
}

/** One row of the layer panel; it is the layer's switch and its legend at once. */
export interface DetailMapLayerRow {
  id: string
  topic: DetailMapTopic
  label: string
  visible: boolean
  icon?: string
  /** Colour swatch for layers drawn as areas, which have no icon. */
  color?: string
  /** Places drawn on the map. */
  count?: number
  /** State in words, e.g. how close a hazard zone is. */
  note?: string
  /** What the symbols mean when one layer draws several. */
  kinds?: { kind: string, label: string, icon: string }[]
}
