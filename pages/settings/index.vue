<script setup lang="ts">
import { Loader2, RefreshCw } from 'lucide-vue-next'
import { useCountrySources } from '~/composables/settings/useCountrySources'
import { useCountryStatus } from '~/composables/settings/useCountryStatus'
import { STATUS_STAGES } from '~/lib/settings-status'

definePageMeta({ layout: 'settings' })

const { locale } = useI18n()
const { status, pending, error, load, ensureLoaded, totalCounts } = useCountryStatus()
const { enabledCodes, error: sourcesError, load: loadSources } = useCountrySources()

const totals = computed(() => STATUS_STAGES.map((stage) => ({ stage, counts: totalCounts(stage, enabledCodes.value) })))

onMounted(() => Promise.all([ensureLoaded(), loadSources()]))
</script>

<template>
  <div class="space-y-8">
    <h1 class="text-2xl font-bold">{{ $t('settings.nav.overview') }}</h1>

    <SettingsAutomationCard />

    <section class="space-y-3">
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-lg font-semibold">{{ $t('settings.overview.totals') }}</h2>
        <Button type="button" variant="outline" size="sm" :disabled="pending" @click="load">
          <Loader2 v-if="pending" class="h-4 w-4 animate-spin" />
          <RefreshCw v-else class="h-4 w-4" />
          {{ $t('settings.refresh') }}
        </Button>
      </div>
      <p v-if="error || sourcesError" role="alert" class="text-sm text-destructive">{{ error || sourcesError }}</p>
      <div v-if="status && enabledCodes.length > 0" class="divide-y rounded-lg border px-4">
        <div v-for="{ stage, counts } in totals" :key="stage" class="grid items-center gap-x-4 gap-y-2 py-3 md:grid-cols-[9rem_1fr_16rem]">
          <span class="text-sm font-medium">{{ $t(`settings.stages.${stage}`) }}</span>
          <SettingsStatusBar :counts="counts" />
          <span class="text-sm text-muted-foreground tabular-nums">
            {{ $t('settings.overview.totalsText', { open: counts.open.toLocaleString(locale), error: counts.error.toLocaleString(locale) }) }}
          </span>
        </div>
      </div>
      <Button as-child variant="outline" size="sm">
        <NuxtLink to="/settings/countries">{{ $t('settings.overview.toCountries') }}</NuxtLink>
      </Button>
    </section>
  </div>
</template>
