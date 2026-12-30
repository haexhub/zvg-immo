<script setup lang="ts">
import { Loader2, RefreshCw } from '@lucide/vue'
import { useCountrySources } from '~/composables/settings/useCountrySources'
import { useCrawlActivity } from '~/composables/settings/useCrawlActivity'
import { useCountryStatus } from '~/composables/settings/useCountryStatus'
import { useCountryStatusActions } from '~/composables/settings/useCountryStatusActions'
import { countrySelectionQuery, countryStages, mostUrgentBucket, STATUS_BUCKETS, STATUS_STAGES, type StatusStage } from '~/lib/settings-status'

definePageMeta({ layout: 'settings' })

const { t, locale } = useI18n()
const countryLabel = useCountryLabel()
const { status, pending, error, load, stageCounts } = useCountryStatus()
const { sources, sortedSources, enabledCodes, pending: sourcesPending, error: sourcesError, load: loadSources, setEnabled } = useCountrySources()

const { activity, load: loadActivity } = useCrawlActivity(() => { void load() })

const onlyErrors = ref(false)

const activated = ref('')
const { actionPending, actionError, actionStarted, forceStage } = useCountryStatusActions(activated, load, () => false)

/** A newly enabled country is crawled right away instead of at the next scheduled run. */
async function toggle(country: string, enabled: boolean): Promise<void> {
  actionError.value = null
  actionStarted.value = null
  if (!await setEnabled(country, enabled) || !enabled) return
  activated.value = country
  await forceStage('crawl')
  await loadActivity()
}

const rows = computed(() => sortedSources.value
  .map((source) => ({
    ...source,
    label: countryLabel(source.code, source.name),
    stages: STATUS_STAGES.map((stage) => ({ stage, counts: stageCounts(source.code, { stage }) })),
  }))
  .filter((row) => !onlyErrors.value || (row.enabled && row.stages.some(({ counts }) => counts.error > 0))))

/** Translation opens the language that needs attention most. */
function stageLink(country: string, stage: StatusStage) {
  const languages = countryStages(country).filter((item) => item.stage === stage)
  const target = (['error', 'open'] as const)
    .map((bucket) => languages.find((item) => stageCounts(country, item)[bucket] > 0))
    .find(Boolean) ?? languages[0]!
  return { path: `/settings/countries/${country}`, query: countrySelectionQuery({ ...target, bucket: mostUrgentBucket(stageCounts(country, target)) }) }
}

/** The label replaces the cell's content, so it has to name a running crawl too. */
function cellLabel(country: string, label: string, stage: StatusStage, counts: { open: number, error: number }): string {
  const text = t('settings.countries.openStage', { country: label, stage: t(`settings.stages.${stage}`), open: counts.open, error: counts.error })
  const state = stage === 'crawl' ? activity.value[country] : undefined
  return state ? `${text}, ${t(`settings.statusSummary.${state}`)}` : text
}

onMounted(loadSources)
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-bold">{{ $t('settings.nav.countries') }}</h1>
      <ShadcnButton type="button" variant="outline" size="sm" :disabled="pending" @click="load">
        <Loader2 v-if="pending" class="h-4 w-4 animate-spin" />
        <RefreshCw v-else class="h-4 w-4" />
        {{ $t('settings.refresh') }}
      </ShadcnButton>
    </div>
    <p class="text-sm text-muted-foreground">{{ $t('settings.sources.description') }}</p>

    <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    <p v-if="sourcesError" role="alert" class="text-sm text-destructive">{{ sourcesError }}</p>
    <p v-if="actionError" role="alert" class="text-sm text-destructive">{{ countryLabel(activated) }}: {{ actionError }}</p>
    <p v-else-if="actionStarted" role="status" class="text-sm text-success">{{ countryLabel(activated) }}: {{ actionStarted }}</p>

    <div v-if="!sources && !sourcesError" class="flex justify-center py-12">
      <Loader2 class="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
    <template v-else-if="sources">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <ShadcnLabel class="flex items-center gap-2 font-normal">
          <ShadcnCheckbox v-model="onlyErrors" :disabled="!status" />
          {{ $t('settings.countries.onlyErrors') }}
        </ShadcnLabel>
        <p class="text-xs text-muted-foreground">{{ $t('settings.sources.enabledCount', { enabled: enabledCodes.length, total: sources.length }) }}</p>
      </div>
      <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li v-for="bucket in STATUS_BUCKETS" :key="bucket" class="flex items-center gap-1.5">
          <SettingsStatusBar :counts="{ done: 0, pending: 0, open: 0, error: 0, total: 1, [bucket]: 1 }" class="w-3" />
          {{ $t(`settings.buckets.${bucket}`) }}
        </li>
      </ul>

      <p v-if="rows.length === 0" class="py-12 text-center text-sm text-muted-foreground">{{ $t('settings.countries.noErrors') }}</p>
      <div v-else class="overflow-x-auto rounded-lg border">
        <ShadcnTable class="min-w-3xl">
          <ShadcnTableHeader>
            <ShadcnTableRow>
              <ShadcnTableHead>{{ $t('settings.countries.country') }}</ShadcnTableHead>
              <ShadcnTableHead v-for="stage in STATUS_STAGES" :key="stage" class="w-[18%]">{{ $t(`settings.stages.${stage}`) }}</ShadcnTableHead>
              <ShadcnTableHead class="w-16">{{ $t('settings.countries.active') }}</ShadcnTableHead>
            </ShadcnTableRow>
          </ShadcnTableHeader>
          <ShadcnTableBody>
            <ShadcnTableRow v-for="row in rows" :key="row.code">
              <ShadcnTableCell class="whitespace-normal">
                <NuxtLink :to="stageLink(row.code, 'crawl').path" class="font-medium hover:underline">{{ row.label }}</NuxtLink>
                <p class="text-xs text-muted-foreground" :title="row.platforms.map((platform) => platform.name).join(', ')">
                  {{ $t('settings.countries.summary', { auctions: status ? row.stages[0]!.counts.total.toLocaleString(locale) : '…', platforms: row.platforms.length }) }}
                </p>
              </ShadcnTableCell>
              <template v-if="row.enabled">
                <ShadcnTableCell v-for="{ stage, counts } in row.stages" :key="stage">
                  <NuxtLink
                    v-if="status"
                    :to="stageLink(row.code, stage)"
                    :aria-label="cellLabel(row.code, row.label, stage, counts)"
                    class="block rounded-md p-1.5 outline-none hover:bg-hover focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <SettingsStatusSummary :counts="counts" :activity="stage === 'crawl' ? activity[row.code] : undefined" />
                  </NuxtLink>
                  <span v-else class="block h-2 rounded-full bg-muted" :class="{ 'animate-pulse': pending }" />
                </ShadcnTableCell>
              </template>
              <ShadcnTableCell v-else :colspan="STATUS_STAGES.length" class="text-sm text-muted-foreground">{{ $t('settings.countries.inactive') }}</ShadcnTableCell>
              <ShadcnTableCell>
                <ShadcnSwitch
                  :model-value="row.enabled"
                  :disabled="sourcesPending || actionPending !== null"
                  :aria-label="$t('settings.countries.toggle', { country: row.label })"
                  @update:model-value="(value: boolean) => toggle(row.code, value)"
                />
              </ShadcnTableCell>
            </ShadcnTableRow>
          </ShadcnTableBody>
        </ShadcnTable>
      </div>
    </template>
  </div>
</template>
