<script setup lang="ts">
import type { GeoAuction } from '~/server/api/auctions-geo.get'
import type { AuctionSummary } from '~/server/api/auctions.get'

defineProps<{
  auctions: GeoAuction[]
  auctionSummaries?: Map<string, AuctionSummary>
  selectedCountries: string[]
  activeAuctionKey?: string | null
  fitKey: string
  initialView?: { lat: number; lng: number; zoom: number } | null
  geoPending: boolean
  hasGeoData: boolean
  geoError?: { statusMessage?: string; message?: string } | null
}>()

const emit = defineEmits<{
  (e: 'bounds-change', bounds: { north: number; south: number; east: number; west: number }): void
  (e: 'view-change', view: { lat: number; lng: number; zoom: number }): void
  (e: 'auction-hover', key: string | null): void
  (e: 'auction-select', key: string): void
}>()
</script>

<template>
  <div class="relative h-full flex flex-col">
    <p v-if="geoError && !hasGeoData" role="alert" class="py-12 text-center text-destructive">
      {{ $t('search.geoError', { msg: geoError.statusMessage || geoError.message }) }}
    </p>
    <template v-else>
      <!-- Mount immediately so tiles render right away; markers stream in
           as geoData arrives instead of gating the whole map behind it. -->
      <AuctionMap
        :auctions="auctions"
        :auction-summaries="auctionSummaries"
        :selected-countries="selectedCountries"
        :active-auction-key="activeAuctionKey"
        :fit-key="fitKey"
        :initial-view="initialView"
        @bounds-change="emit('bounds-change', $event)"
        @view-change="emit('view-change', $event)"
        @auction-hover="emit('auction-hover', $event)"
        @auction-select="emit('auction-select', $event)"
      />
      <p
        v-if="geoPending && !hasGeoData"
        class="absolute top-3 left-1/2 -translate-x-1/2 rounded-md border bg-card px-3 py-1 text-xs text-muted-foreground shadow-sm"
      >
        {{ $t('search.loadingLocations') }}
      </p>
    </template>
  </div>
</template>
