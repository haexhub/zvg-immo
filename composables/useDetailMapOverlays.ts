import { Feature } from 'ol'
import type OlMap from 'ol/Map'
import type BaseLayer from 'ol/layer/Base'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import Point from 'ol/geom/Point'
import { circular } from 'ol/geom/Polygon'
import { fromLonLat } from 'ol/proj'
import { Fill, Icon, Stroke, Style } from 'ol/style'
import { minOf } from '~/lib/array-math'
import { arcGisMapLayer } from '~/lib/arcgis-export-layer'
import { FLOOD_MAP_COLOR, ODOR_FILL_COLOR, ODOR_STROKE_COLOR, featureColor, hazardRadius, hazardStatusColor, rgba } from '~/lib/auction-map-overlays'
import { cadastralParcelLayer, cadastralParcelSourceFor } from '~/lib/cadastral-parcels'
import { groupMapFeatures, type DetailMapLayerRow } from '~/lib/detail-map-layers'
import { featureIconDataUri, hazardIconDataUri, odorLegendIconDataUri } from '~/lib/mapFeatureIcon'
import { escapeHtml } from '~/lib/utils'
import type { HazardAssessment, LocationContext, LocationMapFeature, LocationMapFeatureKind } from '~/types/auction'

const HOVER_SCALE = 1.5
const HOVER_LAYER_Z_INDEX = 10
// Roads arrive as one point per mapped segment, dozens in a town: drawn small
// they read as a line instead of burying every other marker.
const ROAD_SCALE = 0.6
const ODOR_MAX_DISTANCE_METERS = 5_000

interface Overlay {
  layer: BaseLayer
  /** Read on every evaluation, so labels follow a switch of the language. */
  row: () => Omit<DetailMapLayerRow, 'id' | 'visible'>
}

export interface DetailMapOverlayInput {
  lat: number
  lng: number
  hazards?: HazardAssessment[] | null
  locationContext?: LocationContext | null
  country?: string
  region?: string
}

/**
 * The detail map's own overlays (places, hazards, smell radius, EU flood map,
 * parcels) with the rows that switch and explain them. `layers` goes into the
 * map's constructor below the subject marker.
 */
export function useDetailMapOverlays(input: DetailMapOverlayInput, options: { map: Ref<OlMap | null> }) {
  const { t } = useI18n()
  const { hazardDetailLine, hazardLabel, hazardOverlayLabel, hazardStatusLabel } = useHazardDisplay()
  const { formatDistance } = useAuctionDetailFormatters()

  const overlays = new Map<string, Overlay>()
  const visible = reactive<Record<string, boolean>>({})
  const hovered = shallowRef<{ id: string, kind?: string } | null>(null)

  function add(id: string, layer: BaseLayer, initiallyVisible: boolean, row: Overlay['row']): void {
    layer.setVisible(initiallyVisible)
    visible[id] = initiallyVisible
    overlays.set(id, { layer, row })
  }

  function isHovered(id: string, kind?: string): boolean {
    const target = hovered.value
    return target?.id === id && (target.kind == null || target.kind === kind)
  }

  function circle(radiusMeters: number) {
    return circular([input.lng, input.lat], radiusMeters).transform('EPSG:4326', 'EPSG:3857')
  }

  function kindLabel(kind: LocationMapFeatureKind): string {
    return t(`objektDetail.mapFeatureKind.${kind}`)
  }

  function kindIcon(kind: LocationMapFeatureKind): string {
    return featureIconDataUri(kind, featureColor({ kind }))
  }

  function placePopup(feature: LocationMapFeature): string {
    const name = feature.name ? `<strong>${escapeHtml(feature.name)}</strong><br>` : ''
    return `${name}${escapeHtml(kindLabel(feature.kind))}<br>${formatDistance(feature.distanceMeters)}`
  }

  function addPlaces(): void {
    for (const group of groupMapFeatures(input.locationContext?.mapFeatures ?? [])) {
      const source = new VectorSource({
        features: group.features.map((place) => {
          const feature = new Feature({ geometry: new Point(fromLonLat([place.lng, place.lat])) })
          feature.set('kind', place.kind)
          feature.set('popupHtml', () => placePopup(place))
          return feature
        }),
      })
      const layer = new VectorLayer({
        source,
        style: (feature) => {
          const kind = feature.get('kind') as LocationMapFeatureKind
          const highlighted = isHovered(group.id, kind)
          const scale = kind === 'major_road' ? ROAD_SCALE : 1
          return new Style({
            image: new Icon({ src: kindIcon(kind), scale: highlighted ? scale * HOVER_SCALE : scale }),
            zIndex: highlighted ? 1 : 0,
          })
        },
      })
      add(group.id, layer, group.initiallyVisible, () => ({
        topic: group.topic,
        label: t(group.labelKey),
        icon: kindIcon(group.presentKinds[0]!),
        count: group.features.length,
        kinds: group.presentKinds.length > 1
          ? group.presentKinds.map((kind) => ({ kind, label: kindLabel(kind), icon: kindIcon(kind) }))
          : undefined,
      }))
    }
  }

  function addOdor(): void {
    const environment = input.locationContext?.environment
    if (!environment) return
    const distances = [environment.nearestHeavyIndustryDistanceMeters, environment.nearestIndustrialDistanceMeters]
      .filter((distance): distance is number => distance != null)
    const nearest = distances.length ? minOf(distances) : null
    if (nearest == null || nearest > ODOR_MAX_DISTANCE_METERS) return
    const feature = new Feature({ geometry: circle(Math.max(nearest, 300)) })
    feature.set('popupHtml', () => `${t('objektDetail.mapLayerOdorSignals')}<br>${formatDistance(nearest)}`)
    const layer = new VectorLayer({
      source: new VectorSource({ features: [feature] }),
      style: () => new Style({
        stroke: new Stroke({ color: ODOR_STROKE_COLOR, width: isHovered('odor') ? 3.5 : 2, lineDash: [4, 6] }),
        fill: new Fill({ color: rgba(ODOR_FILL_COLOR, nearest <= 1000 ? 0.12 : 0.06) }),
      }),
    })
    add('odor', layer, false, () => ({ topic: 'burden', label: t('objektDetail.mapLayerOdorSignals'), icon: odorLegendIconDataUri() }))
  }

  function addHazards(): void {
    for (const [index, hazard] of (input.hazards ?? []).entries()) {
      const id = `hazard:${hazard.hazard}:${index}`
      const color = hazardStatusColor(hazard.status)
      const area = new Feature({ geometry: circle(hazardRadius(hazard)) })
      area.set('popupHtml', () => [hazardOverlayLabel(hazard), hazardDetailLine(hazard)].filter(Boolean).join('<br>'))
      const layer = new VectorLayer({
        source: new VectorSource({ features: [area] }),
        style: () => {
          const highlighted = isHovered(id)
          return new Style({
            stroke: new Stroke({ color, width: highlighted ? 3.5 : 2, lineDash: hazard.status === 'inside' ? undefined : [6, 6] }),
            fill: new Fill({ color: rgba(color, (hazard.status === 'inside' ? 0.18 : 0.08) * (highlighted ? 2 : 1)) }),
          })
        },
      })
      add(id, layer, false, () => ({
        topic: 'hazards',
        label: hazardLabel(hazard.hazard),
        note: hazardStatusLabel(hazard.status),
        icon: hazardIconDataUri(hazard.hazard, color),
      }))
    }
  }

  function addFloodMap(): void {
    const layer = arcGisMapLayer(
      'https://water.discomap.eea.europa.eu/arcgis/rest/services/FloodsDirective/Floods2024_RiskZone_WM/MapServer',
      'show:2',
      0.5,
      'EEA Floods Directive',
    )
    add('flood-map', layer, false, () => ({ topic: 'hazards', label: t('objektDetail.mapLayerFloodRiskAreas'), icon: hazardIconDataUri('flood', FLOOD_MAP_COLOR) }))
  }

  function addParcels(): void {
    const source = cadastralParcelSourceFor(input.country, input.region)
    if (!source) return
    add('parcels', cadastralParcelLayer(source), false, () => ({ topic: 'plot', label: t('objektDetail.mapLayerCadastralParcels') }))
  }

  // Areas first: the map draws in this order, so markers stay on top of them.
  addFloodMap()
  addParcels()
  addHazards()
  addOdor()
  addPlaces()

  // Style functions only run on a render pass, so a new hover target has to
  // request one. A Style's zIndex orders features inside one layer only; the
  // hovered layer itself has to move above the other layers.
  watch(hovered, (target) => {
    for (const [id, { layer }] of overlays) {
      layer.setZIndex(target?.id === id ? HOVER_LAYER_Z_INDEX : 0)
      layer.changed()
    }
  })

  const rows = computed<DetailMapLayerRow[]>(() =>
    [...overlays].map(([id, overlay]) => ({ id, visible: visible[id] ?? false, ...overlay.row() })))

  /** Switches a layer and returns false when the id is not one of these. */
  function setVisible(id: string, value: boolean): boolean {
    const overlay = overlays.get(id)
    if (!overlay) return false
    visible[id] = value
    overlay.layer.setVisible(value)
    // The map opens at zoom 14 but most parcel services only draw from 16-18,
    // so switching the layer on would otherwise look like it did nothing.
    const view = options.map.value?.getView()
    const zoom = view?.getZoom()
    const minZoom = overlay.layer.getMinZoom()
    if (id === 'parcels' && value && view && zoom != null && zoom <= minZoom) {
      view.animate({ zoom: minZoom + 0.2, duration: 300 })
    }
    return true
  }

  return { layers: [...overlays.values()].map(({ layer }) => layer), rows, setVisible, hovered }
}
