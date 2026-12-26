<script setup lang="ts">
import type { Component } from 'vue'
import type { LocationAmenityKind } from '~/types/auction'
import type { AuctionDetail } from '~/server/api/auction/[platform]/[id].get'
import { safeHref } from '~/lib/utils'
import { useAuctionDetailFormatters } from '~/composables/useAuctionDetailFormatters'
import { useLocationContextLabels } from '~/composables/useLocationContextLabels'
import { usePlaceNameTranslations } from '~/composables/usePlaceNameTranslations'
import { translatablePlaceNames } from '~/lib/content-language'
import {
  Coffee,
  Fuel,
  GraduationCap,
  Hospital,
  Landmark,
  Library,
  Pill,
  ShoppingCart,
  Stethoscope,
  Trees,
  Utensils,
  UtensilsCrossed,
} from '@lucide/vue'

// Same glyph choice per kind as the detail map's POI markers (lib/mapFeatureIcon.ts)
// so a "Supermarkt" reads as the same shape whether it's a map pin or a list row.
const AMENITY_ICONS: Record<LocationAmenityKind, Component> = {
  groceries: ShoppingCart,
  education: GraduationCap,
  healthcare: Stethoscope,
  hospital: Hospital,
  pharmacy: Pill,
  banking: Landmark,
  fuel: Fuel,
  food: UtensilsCrossed,
  restaurant: Utensils,
  cafe: Coffee,
  leisure: Library,
  recreation: Trees,
}

const props = defineProps<{
  auction: AuctionDetail
}>()

const intlLocale = useIntlLocale()
const {
  formatDistance,
  formatShortDate,
  formatConcentration,
  formatPopulation,
  demographicSignalLabel,
} = useAuctionDetailFormatters()

const locationContext = computed(() => props.auction.locationEnrichment?.locationContext ?? null)
const nearbyPlaces = computed(() => locationContext.value?.nearbyPlaces ?? [])
const locationMobility = computed(() => locationContext.value?.mobility ?? null)
const locationAmenities = computed(() => locationContext.value?.amenities ?? [])
const locationQuality = computed(() => locationContext.value?.quality ?? null)
const locationEnvironment = computed(() => locationContext.value?.environment ?? null)
const heavyIndustrySites = computed(() => locationEnvironment.value?.heavyIndustrySites ?? [])
const reportedNoise = computed(() => locationEnvironment.value?.reportedNoise ?? [])
const airQuality = computed(() => locationEnvironment.value?.airQuality ?? null)
const climateNormals = computed(() => locationEnvironment.value?.climateNormals ?? null)
const leisureTourismAvailable = computed(() => props.auction.leisureTourism.eigennutzung.label !== 'keine_angaben')
const locationDemographics = computed(() => locationContext.value?.demographics ?? null)
const neighborhoodContext = computed(() => locationContext.value?.neighborhood ?? null)
const neighborhoodNotes = computed(() => neighborhoodContext.value?.notes ?? [])

const { displayName: placeDisplayName } = usePlaceNameTranslations({
  names: computed(() => translatablePlaceNames(locationContext.value)),
  country: computed(() => props.auction.country),
  auction: computed(() => ({ platform: props.auction.platform, externalId: props.auction.externalId })),
})

const {
  locationQualityLabel,
  locationQualityClass,
  locationSignalLabel,
  locationCaveatLabel,
  placeKindLabel,
  publicTransportLevelLabel,
  roadAccessLevelLabel,
  noisyRoadLevelLabel,
  aviationNoiseLevelLabel,
  airportKindLabel,
  industrialSiteKindLabel,
  noiseObservationLabel,
  airQualityLevelLabel,
  environmentSignalLabel,
  declineRiskLabel,
  demographicReasonLabel,
  demographicCaveatLabel,
  amenityKindLabel,
  settlementPatternLabel,
  neighborhoodNoteLabel,
} = useLocationContextLabels()

</script>

<template>
  <section class="mt-8 space-y-5">
    <h2 class="text-2xl font-semibold tracking-tight">{{ $t('objektDetail.location') }}</h2>
    <template v-if="auction.lat != null && auction.lng != null">
      <div>
        <div v-if="locationContext" class="space-y-6">
          <DetailSectionCard v-if="locationQuality" :title="$t('objektDetail.locationQualityTitle')">
            <div class="space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <ShadcnBadge variant="outline" :class="locationQualityClass(locationQuality.verdict)">
                  {{ locationQualityLabel(locationQuality.verdict) }}
                </ShadcnBadge>
                <span class="text-sm font-semibold tabular-nums">{{ locationQuality.score }}/100</span>
              </div>
              <div v-if="locationQuality.strengths.length || locationQuality.weaknesses.length" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div v-if="locationQuality.strengths.length" class="rounded-md border bg-success/10 p-3">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-success">{{ $t('objektDetail.locationStrengths') }}</h3>
                  <ul class="mt-2 list-disc list-inside space-y-1 text-xs text-success">
                    <li v-for="(item, i) in locationQuality.strengths" :key="i">{{ locationSignalLabel(item) }}</li>
                  </ul>
                </div>
                <div v-if="locationQuality.weaknesses.length" class="rounded-md border bg-warning/10 p-3">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-warning">{{ $t('objektDetail.locationWeaknesses') }}</h3>
                  <ul class="mt-2 list-disc list-inside space-y-1 text-xs text-warning">
                    <li v-for="(item, i) in locationQuality.weaknesses" :key="i">{{ locationSignalLabel(item) }}</li>
                  </ul>
                </div>
              </div>
            </div>
          </DetailSectionCard>

          <!-- Two columns on wide screens: these cards are short and many. -->
          <div class="space-y-6 xl:columns-2 xl:gap-6">
            <DetailSectionCard class="break-inside-avoid" :title="$t('objektDetail.nearbyPlaces')">
              <div class="space-y-5">
                <div>
                  <h3 class="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearbyPlacesTitle') }}</h3>
                  <ul v-if="nearbyPlaces.length" class="divide-y rounded-md border text-sm">
                    <li
                      v-for="place in nearbyPlaces"
                      :key="`${place.kind}:${place.name}:${place.distanceMeters}`"
                      class="flex items-start justify-between gap-3 px-3 py-2.5"
                    >
                      <span class="min-w-0">
                        <span class="block truncate font-medium">{{ placeDisplayName(place.name) }}</span>
                        <span class="text-xs text-muted-foreground">
                          {{ placeKindLabel(place.kind) }}
                          <span v-if="formatPopulation(place)"> · {{ formatPopulation(place) }}</span>
                        </span>
                      </span>
                      <span class="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                        {{ formatDistance(place.distanceMeters) }}
                      </span>
                    </li>
                  </ul>
                  <p v-else class="text-sm text-muted-foreground">{{ $t('objektDetail.noNearbyPlaces') }}</p>
                </div>

                <div v-if="locationMobility" class="space-y-3">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.mobilityTitle') }}</h3>
                  <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 xl:grid-cols-2">
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.publicTransport') }}</dt>
                      <dd class="font-medium">{{ publicTransportLevelLabel(locationMobility.publicTransportLevel) }}</dd>
                    </div>
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestStop') }}</dt>
                      <dd class="font-medium tabular-nums">{{ formatDistance(locationMobility.nearestStopDistanceMeters) }}</dd>
                    </div>
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.roadAccess') }}</dt>
                      <dd class="font-medium">{{ roadAccessLevelLabel(locationMobility.roadAccessLevel) }}</dd>
                    </div>
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestMajorRoad') }}</dt>
                      <dd class="font-medium tabular-nums">{{ formatDistance(locationMobility.nearestMajorRoadDistanceMeters) }}</dd>
                    </div>
                    <div v-if="locationMobility.nearestRailStationDistanceMeters != null">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestRail') }}</dt>
                      <dd class="font-medium tabular-nums">{{ formatDistance(locationMobility.nearestRailStationDistanceMeters) }}</dd>
                    </div>
                    <div v-if="locationMobility.regionalRailConnection != null">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.regionalRailConnection') }}</dt>
                      <dd class="font-medium">{{ locationMobility.regionalRailConnection === 'available' ? $t('objektDetail.railConnectionAvailable') : $t('objektDetail.railConnectionNotDetected') }}</dd>
                      <dd v-if="locationMobility.regionalRailStationName" class="text-xs text-muted-foreground">{{ placeDisplayName(locationMobility.regionalRailStationName) }}</dd>
                    </div>
                    <div v-if="locationMobility.nationalRailConnection != null">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nationalRailConnection') }}</dt>
                      <dd class="font-medium">{{ locationMobility.nationalRailConnection === 'available' ? $t('objektDetail.railConnectionAvailable') : $t('objektDetail.railConnectionNotDetected') }}</dd>
                      <dd v-if="locationMobility.nationalRailStationName" class="text-xs text-muted-foreground">{{ placeDisplayName(locationMobility.nationalRailStationName) }}</dd>
                    </div>
                    <div v-if="locationMobility.ferryAccessLikely">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.ferryAccess') }}</dt>
                      <dd class="font-medium">
                        {{ locationMobility.nearestFerryTerminalDistanceMeters != null ? formatDistance(locationMobility.nearestFerryTerminalDistanceMeters) : $t('objektDetail.ferryRouteNearby') }}
                      </dd>
                    </div>
                  </dl>
                  <p class="text-xs text-muted-foreground">
                    {{ $t('objektDetail.publicTransportStops', { near: locationMobility.stopCountWithin1000m, wider: locationMobility.stopCountWithin3000m }) }}
                  </p>
                </div>
              </div>
            </DetailSectionCard>

            <DetailSectionCard v-if="locationEnvironment" class="break-inside-avoid" :title="$t('objektDetail.environmentTitle')">
              <div class="space-y-3">
                <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 xl:grid-cols-2">
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.noisyRoads') }}</dt>
                    <dd class="font-medium">{{ noisyRoadLevelLabel(locationEnvironment.noisyRoadLevel) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.aviationNoise') }}</dt>
                    <dd class="font-medium">{{ aviationNoiseLevelLabel(locationEnvironment.aviationNoiseLevel) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestMotorway') }}</dt>
                    <dd class="font-medium tabular-nums">{{ formatDistance(locationEnvironment.nearestMotorwayDistanceMeters) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestAirport') }}</dt>
                    <dd class="font-medium tabular-nums">{{ formatDistance(locationEnvironment.nearestAirportDistanceMeters) }}</dd>
                    <dd v-if="locationEnvironment.nearestAirportName" class="text-xs text-muted-foreground">
                      {{ placeDisplayName(locationEnvironment.nearestAirportName) }} · {{ airportKindLabel(locationEnvironment.nearestAirportKind) }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestRunway') }}</dt>
                    <dd class="font-medium tabular-nums">{{ formatDistance(locationEnvironment.nearestRunwayDistanceMeters) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestHelipad') }}</dt>
                    <dd class="font-medium tabular-nums">{{ formatDistance(locationEnvironment.nearestHelipadDistanceMeters) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestIndustrial') }}</dt>
                    <dd class="font-medium tabular-nums">{{ formatDistance(locationEnvironment.nearestIndustrialDistanceMeters) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.nearestHeavyIndustry') }}</dt>
                    <dd class="font-medium tabular-nums">{{ formatDistance(locationEnvironment.nearestHeavyIndustryDistanceMeters) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.commercialAreas') }}</dt>
                    <dd class="font-medium tabular-nums">{{ locationEnvironment.commercialCountWithin3000m.toLocaleString(intlLocale) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.industrialAreas') }}</dt>
                    <dd class="font-medium tabular-nums">{{ locationEnvironment.industrialCountWithin3000m.toLocaleString(intlLocale) }}</dd>
                  </div>
                </dl>
                <div v-if="heavyIndustrySites.length" class="space-y-2">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    {{ $t('objektDetail.nearbyIndustrialSitesTitle') }}
                  </h3>
                  <ul class="divide-y rounded-md border text-sm">
                    <li
                      v-for="(site, i) in heavyIndustrySites"
                      :key="i"
                      class="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <span class="min-w-0 truncate">
                        {{ industrialSiteKindLabel(site.kind) }}
                        <span v-if="site.name" class="text-muted-foreground"> · {{ placeDisplayName(site.name) }}</span>
                      </span>
                      <span class="shrink-0 font-medium tabular-nums text-muted-foreground">{{ formatDistance(site.distanceMeters) }}</span>
                    </li>
                  </ul>
                </div>
                <div v-if="reportedNoise.length" class="space-y-2">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    {{ $t('objektDetail.reportedNoiseTitle') }}
                  </h3>
                  <ul class="divide-y rounded-md border text-sm">
                    <li
                      v-for="observation in reportedNoise"
                      :key="`${observation.source}-${observation.indicator}`"
                      class="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <span>{{ noiseObservationLabel(observation) }}</span>
                      <span class="shrink-0 font-medium tabular-nums">{{ observation.bandLabel }}</span>
                    </li>
                  </ul>
                  <p class="text-xs text-muted-foreground">
                    {{ $t('objektDetail.reportedNoiseHint') }}
                  </p>
                </div>
                <div v-if="airQuality" class="space-y-2">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    {{ $t('objektDetail.airQualityTitle') }}
                  </h3>
                  <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 xl:grid-cols-2">
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.airQualityIndex') }}</dt>
                      <dd class="font-medium">
                        {{ airQualityLevelLabel(airQuality.level) }}
                        <span v-if="airQuality.index != null" class="tabular-nums text-muted-foreground">({{ airQuality.index }})</span>
                      </dd>
                    </div>
                    <div v-if="airQuality.particulateMatter25 != null">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.airQualityPm25') }}</dt>
                      <dd class="font-medium tabular-nums">{{ formatConcentration(airQuality.particulateMatter25) }}</dd>
                    </div>
                    <div v-if="airQuality.particulateMatter10 != null">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.airQualityPm10') }}</dt>
                      <dd class="font-medium tabular-nums">{{ formatConcentration(airQuality.particulateMatter10) }}</dd>
                    </div>
                    <div v-if="airQuality.nitrogenDioxide != null">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.airQualityNo2') }}</dt>
                      <dd class="font-medium tabular-nums">{{ formatConcentration(airQuality.nitrogenDioxide) }}</dd>
                    </div>
                    <div v-if="airQuality.ozone != null">
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.airQualityOzone') }}</dt>
                      <dd class="font-medium tabular-nums">{{ formatConcentration(airQuality.ozone) }}</dd>
                    </div>
                  </dl>
                  <p class="text-xs text-muted-foreground">{{ $t('objektDetail.airQualityHint') }}</p>
                </div>
                <ul v-if="locationEnvironment.riskSignals.length" class="list-disc list-inside space-y-1 text-xs text-muted-foreground">
                  <li v-for="(item, i) in locationEnvironment.riskSignals" :key="i">{{ environmentSignalLabel(item) }}</li>
                </ul>
              </div>
            </DetailSectionCard>

            <!-- Before the tall climate card, so the first column fills up. -->
            <DetailSectionCard v-if="leisureTourismAvailable" class="break-inside-avoid" :title="$t('objektDetail.leisureTourismTitle')">
              <AuctionLeisureTourismProfiles :profiles="props.auction.leisureTourism" />
            </DetailSectionCard>

            <DetailSectionCard v-if="climateNormals" class="break-inside-avoid" :title="$t('objektDetail.climateTitle')">
              <AuctionClimateNormalsChart :normals="climateNormals" />
            </DetailSectionCard>

            <DetailSectionCard v-if="locationDemographics" class="break-inside-avoid" :title="$t('objektDetail.demographicsTitle')">
              <div class="space-y-3">
                <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 xl:grid-cols-2">
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.youthSignal') }}</dt>
                    <dd class="font-medium">{{ demographicSignalLabel(locationDemographics.youthSignal) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.employmentSignal') }}</dt>
                    <dd class="font-medium">{{ demographicSignalLabel(locationDemographics.employmentSignal) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.declineRisk') }}</dt>
                    <dd class="font-medium">{{ declineRiskLabel(locationDemographics.declineRisk) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.universityDistance') }}</dt>
                    <dd class="font-medium tabular-nums">{{ formatDistance(locationDemographics.universityDistanceMeters) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.schoolsChildcare') }}</dt>
                    <dd class="font-medium tabular-nums">{{ locationDemographics.schoolOrChildcareCountWithin3000m.toLocaleString(intlLocale) }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.workplaceSignals') }}</dt>
                    <dd class="font-medium tabular-nums">{{ locationDemographics.workplaceSignalCountWithin5000m.toLocaleString(intlLocale) }}</dd>
                  </div>
                </dl>
                <ul v-if="locationDemographics.reasons.length" class="list-disc list-inside space-y-1 text-xs text-muted-foreground">
                  <li v-for="(item, i) in locationDemographics.reasons" :key="i">{{ demographicReasonLabel(item) }}</li>
                </ul>
              </div>
            </DetailSectionCard>

            <DetailSectionCard v-if="locationAmenities.length || neighborhoodContext" class="break-inside-avoid" :title="$t('objektDetail.dailyNeedsNeighborhoodTitle')">
              <div class="space-y-5">
                <div v-if="locationAmenities.length" class="space-y-3">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.dailyNeedsTitle') }}</h3>
                  <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 xl:grid-cols-2">
                    <div v-for="item in locationAmenities" :key="item.kind">
                      <dt class="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
                        <component :is="AMENITY_ICONS[item.kind]" class="h-3.5 w-3.5 shrink-0" />
                        {{ amenityKindLabel(item.kind) }}
                      </dt>
                      <dd class="font-medium tabular-nums">{{ formatDistance(item.nearestDistanceMeters) }}</dd>
                      <dd class="text-xs text-muted-foreground">{{ $t('objektDetail.amenityCounts', { near: item.countWithin1000m, wider: item.countWithin5000m }) }}</dd>
                    </div>
                  </dl>
                </div>

                <div v-if="neighborhoodContext" class="space-y-3">
                  <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.neighborhoodSignalsTitle') }}</h3>
                  <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 xl:grid-cols-2">
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.settlementPattern') }}</dt>
                      <dd class="font-medium">{{ settlementPatternLabel(neighborhoodContext.settlementPattern) }}</dd>
                    </div>
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.buildingDensity') }}</dt>
                      <dd class="font-medium tabular-nums">
                        {{ neighborhoodContext.buildingDensityPerSqKm == null ? '–' : neighborhoodContext.buildingDensityPerSqKm.toLocaleString(intlLocale, { maximumFractionDigits: 0 }) }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.amenitiesNearby') }}</dt>
                      <dd class="font-medium tabular-nums">{{ neighborhoodContext.amenityCountWithin1000m.toLocaleString(intlLocale) }}</dd>
                    </div>
                    <div>
                      <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.vacantSignals') }}</dt>
                      <dd class="font-medium tabular-nums">{{ neighborhoodContext.vacantOrRuinCountWithin500m.toLocaleString(intlLocale) }}</dd>
                    </div>
                  </dl>
                  <ul v-if="neighborhoodNotes.length" class="list-disc list-inside space-y-1 text-xs text-muted-foreground">
                    <li v-for="(item, i) in neighborhoodNotes" :key="i">{{ neighborhoodNoteLabel(item) }}</li>
                  </ul>
                </div>
              </div>
            </DetailSectionCard>

            <DetailSectionCard class="break-inside-avoid" :title="$t('objektDetail.locationSourceTitle')">
              <div class="space-y-3">
                <p class="text-xs text-muted-foreground">
                  {{ $t('objektDetail.sourceChecked', { source: locationContext.source.label, date: formatShortDate(locationContext.checkedAt) }) }}
                  <a :href="safeHref(locationContext.source.url)" target="_blank" rel="noopener" class="ml-1 underline underline-offset-2 hover:text-foreground">
                    {{ $t('objektDetail.sourceLink') }}
                  </a>
                </p>
                <ul v-if="locationQuality?.caveats.length" class="list-disc list-inside space-y-1 text-xs text-muted-foreground">
                  <li v-for="(item, i) in locationQuality.caveats" :key="i">{{ locationCaveatLabel(item) }}</li>
                </ul>
                <ul v-if="locationDemographics?.caveats.length" class="list-disc list-inside space-y-1 text-xs text-muted-foreground">
                  <li v-for="(item, i) in locationDemographics.caveats" :key="i">{{ demographicCaveatLabel(item) }}</li>
                </ul>
                <p class="text-xs text-muted-foreground">{{ $t('objektDetail.locationContextDisclaimer') }}</p>
              </div>
            </DetailSectionCard>
          </div>
        </div>
        <DetailSectionCard v-else :title="$t('objektDetail.nearbyPlaces')">
          <p class="text-sm text-muted-foreground">{{ $t('objektDetail.noExternalLocationContext') }}</p>
        </DetailSectionCard>
      </div>
    </template>
    <!-- Stands among the cards above when there are any. -->
    <DetailSectionCard v-if="leisureTourismAvailable && !(locationContext && auction.lat != null && auction.lng != null)" :title="$t('objektDetail.leisureTourismTitle')">
      <AuctionLeisureTourismProfiles :profiles="props.auction.leisureTourism" />
    </DetailSectionCard>
    <DetailSectionCard v-if="auction.lat == null || auction.lng == null" :title="$t('objektDetail.nearbyPlaces')">
      <p class="text-sm text-muted-foreground">{{ $t('objektDetail.noExternalLocationContext') }}</p>
    </DetailSectionCard>
  </section>
</template>
