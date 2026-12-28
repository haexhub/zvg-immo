import type OlMap from 'ol/Map'
import { mapTilerSatelliteStyleUrl, mapTilerStreetsStyleUrl, OPENFREEMAP_STYLE_URL } from '~/lib/map-tiles'
import { useMapTilerVectorBaseLayer } from '~/composables/useMapTilerVectorBaseLayer'

export type MapBaseLayerMode = 'streets' | 'satellite'

/** Shared basemap selection for search and auction detail maps. */
export function useLocalizedMapBaseLayer(options: {
  map: Ref<OlMap | null>
  mode: Ref<MapBaseLayerMode>
  lang: ComputedRef<string>
}) {
  const runtimeConfig = useRuntimeConfig()
  const apiKey = computed(() => String(runtimeConfig.public.maptilerApiKey || '').trim())
  const hasMapTilerApiKey = computed(() => Boolean(apiKey.value))
  const styleUrl = computed(() => {
    if (!apiKey.value) return OPENFREEMAP_STYLE_URL
    return options.mode.value === 'streets'
      ? mapTilerStreetsStyleUrl(apiKey.value, String(runtimeConfig.public.maptilerStreetsMapId || '') || undefined)
      : mapTilerSatelliteStyleUrl(apiKey.value, String(runtimeConfig.public.maptilerSatelliteMapId || '') || undefined)
  })
  const labelsOnly = computed(() => !apiKey.value && options.mode.value === 'satellite')

  useMapTilerVectorBaseLayer({ map: options.map, styleUrl, lang: options.lang, labelsOnly })

  return {
    hasMapTilerApiKey,
    showSatelliteImagery: computed(() => !apiKey.value && options.mode.value === 'satellite'),
  }
}
