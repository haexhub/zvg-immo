<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { useCountryStatusActions } from '~/composables/settings/useCountryStatusActions'
import type { SettingsProblem } from '~/lib/settings-problems'
import { countrySelectionQuery } from '~/lib/settings-status'

/** Failed auctions of one country and step, with the matching retry. */
const props = defineProps<{
  problem: Extract<SettingsProblem, { kind: 'auctions' }>
  text: string
  refresh: () => Promise<void>
}>()

const { country, selection } = props.problem
const { actionPending, actionError, actionStarted, retryBucket } = useCountryStatusActions(country, props.refresh, () => false)
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div class="min-w-0 flex-1 basis-56">
      <p class="text-sm">{{ text }}</p>
      <p v-if="actionError" role="alert" class="text-sm text-destructive">{{ actionError }}</p>
      <p v-else-if="actionStarted" role="status" class="text-sm text-success">{{ actionStarted }}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <!-- Missing OSM data needs an import for the whole country, not a retry. -->
      <Button v-if="selection.stage !== 'osm'" type="button" variant="outline" size="sm" :disabled="actionPending !== null" @click="retryBucket(selection, 'error')">
        <Loader2 v-if="actionPending !== null" class="h-4 w-4 animate-spin" />
        {{ $t('settings.problems.retry') }}
      </Button>
      <Button as-child variant="outline" size="sm">
        <NuxtLink :to="{ path: `/settings/countries/${country}`, query: countrySelectionQuery({ ...selection, bucket: 'error' }) }">{{ $t('settings.problems.show') }}</NuxtLink>
      </Button>
    </div>
  </div>
</template>
