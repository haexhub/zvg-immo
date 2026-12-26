<script setup lang="ts">
import OlMap from 'ol/Map'
import OlView from 'ol/View'
import TileLayer from 'ol/layer/Tile'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import XYZ from 'ol/source/XYZ'
import OSM from 'ol/source/OSM'
import { Feature } from 'ol'
import Point from 'ol/geom/Point'
import { fromLonLat } from 'ol/proj'
import { Icon, Style } from 'ol/style'
import Overlay from 'ol/Overlay'
import { defaults as defaultInteractions } from 'ol/interaction/defaults'
import type BaseLayer from 'ol/layer/Base'
import { Layers } from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { OSM_ATTRIBUTION, mapTilerSatelliteStyleUrl, mapTilerStreetsStyleUrl } from '~/lib/map-tiles'
import { mapPinDataUri, MAP_PIN_ANCHOR } from '~/lib/mapPinIcon'
import type { DetailMapLayerRow, DetailMapTopic } from '~/lib/detail-map-layers'
import type { TourismCategory } from '~/lib/tourism-grid-categories'
import type { HazardAssessment, LocationContext } from '~/types/auction'

const props = defineProps<{
  lat: number
  lng: number
  hazards?: HazardAssessment[] | null
  locationContext?: LocationContext | null
  country?: string
  region?: string
}>()

const { t, locale } = useI18n()
const runtimeConfig = useRuntimeConfig()
const mapTilerApiKey = computed(() => String(runtimeConfig.public.maptilerApiKey || '').trim())
const baseLayer = ref<'streets' | 'satellite'>('streets')
// Same blue as Auction/Map.client.vue's PIN_COLOR (Tailwind's blue-600).
const SUBJECT_PIN_COLOR = '#2563eb'
const controlClass = 'haex-dense inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-900/15 bg-white/95 px-2.5 py-1 text-xs font-semibold text-gray-900 shadow-sm'

// The MapTiler base layer renders as vector tiles (see
// useMapTilerVectorBaseLayer) with labels re-localized to the UI locale — one
// style per mode covers every language. No key configured -> empty URL -> the
// composable stays inert and the raster OSM/Esri fallback below renders
// instead.
const vectorStyleUrl = computed(() => {
  if (!mapTilerApiKey.value) return ''
  return baseLayer.value === 'streets'
    ? mapTilerStreetsStyleUrl(mapTilerApiKey.value, String(runtimeConfig.public.maptilerStreetsMapId || '') || undefined)
    : mapTilerSatelliteStyleUrl(mapTilerApiKey.value, String(runtimeConfig.public.maptilerSatelliteMapId || '') || undefined)
})
const olMapRef = shallowRef<OlMap | null>(null)
useMapTilerVectorBaseLayer({ map: olMapRef, styleUrl: vectorStyleUrl, lang: locale })
const {
  layers: tourismLayers,
  category: tourismCategory,
  categories: tourismCategories,
  visitorActive: tourismVisitorActive,
  visitorBreaks: tourismVisitorBreaks,
  visitorAvailable: tourismVisitorAvailable,
} = useDetailMapTourismLayers({ map: olMapRef })
const { layer: measureLayer, active: measureActive, controlProps: measureControlProps, toggle: toggleMeasure, remove: removeMeasurement } = useDetailMapDistanceMeasure({ map: olMapRef })
const { layers: overlayLayers, rows: overlayRows, setVisible: setOverlayVisible, hovered } = useDetailMapOverlays(props, { map: olMapRef })

const VISITOR_ROW_ID = 'tourism:visitors'
// At most one tourism layer is ever on: switching one on switches the other
// off (useDetailMapTourismLayers), so its rows need no rule of their own.
const tourismRows = computed<DetailMapLayerRow[]>(() => [
  ...tourismCategories.map((def): DetailMapLayerRow => ({
    id: `tourism:${def.category}`,
    topic: 'tourism',
    label: t(`map.tourismCategory.${def.category}`),
    color: def.color,
    visible: tourismCategory.value === def.category,
  })),
  ...(tourismVisitorAvailable.value === false ? [] : [{
    id: VISITOR_ROW_ID,
    topic: 'tourism' as const,
    label: t('map.tourismVisitorToggle'),
    note: t('map.tourismVisitorUnit'),
    visible: tourismVisitorActive.value,
  }]),
])
const layerRows = computed(() => [...overlayRows.value, ...tourismRows.value])

function setLayerVisible(id: string, visible: boolean): void {
  if (setOverlayVisible(id, visible)) return
  if (id === VISITOR_ROW_ID) tourismVisitorActive.value = visible
  else tourismCategory.value = visible ? id.replace('tourism:', '') as TourismCategory : null
}

const panelProps = computed(() => ({ rows: layerRows.value, visitorBreaks: tourismVisitorBreaks.value }))
const openTopics = ref<Record<DetailMapTopic, boolean>>({ everyday: true, burden: true, hazards: true, plot: true, tourism: false })

const layerSheetOpen = ref(false)
// The sheet covers the lower part of the window, so the map goes to the top.
watch(layerSheetOpen, (open) => {
  if (open) mapEl.value?.scrollIntoView({ block: 'start', behavior: 'smooth' })
})
// From `md` on the panel stands beside the map and replaces the sheet.
const panelBesideMap = useMediaQuery('(min-width: 768px)')
watch(panelBesideMap, (beside) => { if (beside) layerSheetOpen.value = false })

const mapEl = ref<HTMLDivElement | null>(null)
const popupEl = ref<HTMLDivElement | null>(null)
let map: OlMap | null = null

onMounted(async () => {
  // The parent gates this component behind v-if="a.lat != null && a.lng != null".
  // The ref binding races with the v-if flip when the data arrives, so wait a
  // tick before reading mapEl — otherwise OpenLayers silently no-ops on a null el.
  await nextTick()
  if (!mapEl.value || !popupEl.value) return

  // The MapTiler vector base layer (useMapTilerVectorBaseLayer, wired up
  // above) is inserted imperatively at the bottom of the layer stack once a
  // key is configured; this raster fallback only renders without one.
  const rasterFallbackLayers: BaseLayer[] = []
  if (!mapTilerApiKey.value) {
    const streets = new TileLayer({ source: new OSM({ attributions: OSM_ATTRIBUTION }) })
    const esriImagery = new TileLayer({
      source: new XYZ({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attributions: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
      }),
    })
    // A dedicated labels/boundaries overlay with a transparent background,
    // paired with satellite imagery (a full opaque basemap blended at low
    // opacity over it would just look washed out).
    const placeLabels = new TileLayer({
      source: new XYZ({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        attributions: 'Tiles &copy; Esri',
      }),
    })
    streets.setVisible(baseLayer.value === 'streets')
    esriImagery.setVisible(baseLayer.value !== 'streets')
    placeLabels.setVisible(baseLayer.value !== 'streets')
    watch(baseLayer, (value) => {
      streets.setVisible(value === 'streets')
      esriImagery.setVisible(value !== 'streets')
      placeLabels.setVisible(value !== 'streets')
    })
    rasterFallbackLayers.push(streets, esriImagery, placeLabels)
  }

  const markerFeature = new Feature({ geometry: new Point(fromLonLat([props.lng, props.lat])) })
  const markerLayer = new VectorLayer({
    source: new VectorSource({ features: [markerFeature] }),
    // Scaled up and always above every overlay (including a hovered
    // one, see HOVER_LAYER_Z_INDEX in useDetailMapOverlays) so the subject property
    // always reads as the one marker that matters. Set on the layer itself,
    // not just the Style, since Style.zIndex alone can't lift a feature
    // above features that live in a different layer.
    zIndex: 20,
    style: new Style({ image: new Icon({ src: mapPinDataUri(SUBJECT_PIN_COLOR), anchor: MAP_PIN_ANCHOR, scale: 1.6 }) }),
  })

  const popupOverlay = new Overlay({
    element: popupEl.value,
    offset: [0, -12],
    positioning: 'bottom-center',
    autoPan: { margin: 20 },
  })

  map = new OlMap({
    target: mapEl.value,
    // OL's own click/drag threshold defaults to 1px, so a mouse/trackpad
    // click that drifts by 2px+ between press and release gets reclassified
    // as a pan and never fires 'click' at all — the popup click handler
    // below then never runs and an open popup can't be dismissed.
    moveTolerance: 8,
    interactions: defaultInteractions({ mouseWheelZoom: false }),
    layers: [...rasterFallbackLayers, ...tourismLayers, ...overlayLayers, measureLayer, markerLayer],
    overlays: [popupOverlay],
    view: new OlView({ center: fromLonLat([props.lng, props.lat]), zoom: 14 }),
  })
  olMapRef.value = map
  // Measuring takes over map clicks (FR-007), so a popup left open from
  // before would otherwise sit there unreachable.
  watch(measureActive, (isActive) => { if (isActive) popupOverlay.setPosition(undefined) })

  map.on('click', (evt) => {
    if (measureActive.value) return
    const feature = map!.forEachFeatureAtPixel(evt.pixel, (f) => f)
    // Stored as a thunk (not a plain string) so the popup re-renders with the
    // active locale/formatters on every click instead of the one baked in
    // when the layers were built in onMounted.
    const popupHtml = feature?.get('popupHtml') as (() => string) | undefined
    const html = popupHtml?.()
    if (!html) {
      popupOverlay.setPosition(undefined)
      return
    }
    popupEl.value!.innerHTML = html
    popupOverlay.setPosition(evt.coordinate)
  })
})

onBeforeUnmount(() => {
  if (map) {
    map.setTarget(undefined)
    map = null
  }
  olMapRef.value = null
})
</script>

<template>
  <div class="overflow-hidden rounded-xl border bg-card md:grid md:h-[36rem] md:grid-cols-[minmax(0,1fr)_16rem]">
    <div class="relative h-[26rem] md:h-full">
      <div ref="mapEl" class="h-full w-full scroll-mt-20" :class="{ 'cursor-crosshair': measureActive }" />
      <div ref="popupEl" class="empty:hidden min-w-[140px] max-w-[260px] rounded-lg bg-white px-2.5 py-1.5 text-xs leading-[1.35] text-gray-900 shadow-lg" />
      <AuctionMapBaseLayerToggle v-model="baseLayer" />
      <div class="absolute top-11 right-2 z-10">
        <AuctionDetailMapMeasureControl
          v-bind="measureControlProps"
          :toggle-class="controlClass"
          @toggle="toggleMeasure"
          @remove="removeMeasurement"
        />
      </div>
      <!-- Not modal: no dark overlay, and the map can be moved while the sheet is open. -->
      <ShadcnSheet v-model:open="layerSheetOpen" :modal="false">
        <ShadcnSheetTrigger as-child>
          <button type="button" class="absolute bottom-2 left-2 z-10 md:hidden" :class="controlClass">
            <Layers class="size-4" /> {{ t('map.layers') }}
          </button>
        </ShadcnSheetTrigger>
        <ShadcnSheetContent
          side="bottom"
          class="max-h-[50dvh] gap-0 rounded-t-xl"
          :close-label="t('common.close')"
          :aria-describedby="undefined"
          @interact-outside.prevent
        >
          <ShadcnSheetHeader><ShadcnSheetTitle>{{ t('map.layers') }}</ShadcnSheetTitle></ShadcnSheetHeader>
          <AuctionDetailMapLayerPanel v-model:open-topics="openTopics" v-bind="panelProps" class="overflow-y-auto pb-6" @change="setLayerVisible" />
        </ShadcnSheetContent>
      </ShadcnSheet>
    </div>
    <AuctionDetailMapLayerPanel
      v-model:open-topics="openTopics"
      v-bind="panelProps"
      class="hidden overflow-y-auto border-l md:block"
      @change="setLayerVisible"
      @hover="hovered = $event"
    />
  </div>
</template>
