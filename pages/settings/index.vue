<script setup lang="ts">
import { Loader2, RefreshCw } from '@lucide/vue'
import { useCountrySources } from '~/composables/settings/useCountrySources'
import { useCountryStatus } from '~/composables/settings/useCountryStatus'
import type { ProblemSources } from '~/lib/settings-problems'
import { STATUS_STAGES } from '~/lib/settings-status'

definePageMeta({ layout: 'settings' })

const { locale } = useI18n()
const { status, pending, error, load, stageCounts, totalCounts } = useCountryStatus()
const { sources, enabledCodes, error: sourcesError, load: loadSources } = useCountrySources()

const totals = computed(() => STATUS_STAGES.map((stage) => ({ stage, counts: totalCounts(stage, enabledCodes.value) })))

const problemList = ref<{ reload: () => Promise<void> } | null>(null)
const problemCountries = computed<ProblemSources['countries']>(() => (status.value && sources.value
  ? { codes: enabledCodes.value, counts: stageCounts }
  : null))

async function refresh(): Promise<void> {
  await Promise.all([load(), loadSources(), problemList.value?.reload()])
}

onMounted(loadSources)
</script>

<template>
  <div class="space-y-8">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-bold">{{ $t('settings.nav.overview') }}</h1>
      <ShadcnButton type="button" variant="outline" size="sm" :disabled="pending" @click="refresh">
        <Loader2 v-if="pending" class="h-4 w-4 animate-spin" />
        <RefreshCw v-else class="h-4 w-4" />
        {{ $t('settings.refresh') }}
      </ShadcnButton>
    </div>

    <SettingsProblemList ref="problemList" :countries="problemCountries" :countries-error="error || sourcesError" :refresh-countries="load" />

    <SettingsAutomationCard />

    <section class="space-y-3">
      <h2 class="text-lg font-semibold">{{ $t('settings.overview.totals') }}</h2>
      <div v-if="status && enabledCodes.length > 0" class="divide-y rounded-lg border px-4">
        <div v-for="{ stage, counts } in totals" :key="stage" class="grid items-center gap-x-4 gap-y-2 py-3 md:grid-cols-[9rem_1fr_16rem]">
          <span class="text-sm font-medium">{{ $t(`settings.stages.${stage}`) }}</span>
          <SettingsStatusBar :counts="counts" />
          <span class="text-sm text-muted-foreground tabular-nums">
            {{ $t('settings.overview.totalsText', { open: counts.open.toLocaleString(locale), error: counts.error.toLocaleString(locale) }) }}
          </span>
        </div>
      </div>
      <ShadcnButton as-child variant="outline" size="sm">
        <NuxtLink to="/settings/countries">{{ $t('settings.overview.toCountries') }}</NuxtLink>
      </ShadcnButton>
    </section>
  </div>
</template>
