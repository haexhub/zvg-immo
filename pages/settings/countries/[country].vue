<script setup lang="ts">
import { ArrowLeft, Loader2, RefreshCw } from '@lucide/vue'
import { fetchStatusSnapshots } from '~/composables/settings/fetchCountryStatusOverview'
import { useAutomationSettings } from '~/composables/settings/useAutomationSettings'
import { useCountrySources } from '~/composables/settings/useCountrySources'
import { useCountryStatus } from '~/composables/settings/useCountryStatus'
import { useCountryStatusActions } from '~/composables/settings/useCountryStatusActions'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { DailyStatusSnapshot, StatusBucket } from '~/composables/settings/useSettingsStatusOverview'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { countrySelectionQuery, countryStages, mostUrgentBucket, parseCountrySelection, runLimit, stageBuckets, type StageSelection } from '~/lib/settings-status'

// Without the key two countries would share one instance and its running polls.
definePageMeta({ layout: 'settings', key: (route) => route.path })

const route = useRoute()
const country = String(route.params.country).toLowerCase()
const { t, locale } = useI18n()
const countryLabel = useCountryLabel()
const { formatBatchDate, onRunsFinished } = useSettingsTaskOverview()
const { status, pending, error, load, osmStatus, stageCounts } = useCountryStatus()
const { sources, error: sourcesError, load: loadSources } = useCountrySources()
const { settings: automation, error: automationError, load: loadAutomation } = useAutomationSettings()
const { error: historyError, run: runHistory } = useSettingsAction()
const snapshots = ref<DailyStatusSnapshot[] | null>(null)
const table = ref<{ reload: () => Promise<void> } | null>(null)

const source = computed(() => sources.value?.find((item) => item.code === country))
const name = computed(() => countryLabel(country, source.value?.name))
const stages = countryStages(country)

const requested = computed(() => parseCountrySelection(route.query, country))
const counts = computed(() => stageCounts(country, requested.value))
// Settled once per step instead of following the counters: when the last
// failure is retried, the table must not jump to another state by itself.
const fallbackBucket = ref<StatusBucket>('done')
watch([() => requested.value.stage, () => requested.value.lang, () => status.value !== null], () => {
  fallbackBucket.value = mostUrgentBucket(counts.value)
}, { immediate: true })
const selection = computed(() => ({ ...requested.value, bucket: requested.value.bucket ?? fallbackBucket.value }))

onRunsFinished(() => { void table.value?.reload() })

async function refresh(): Promise<void> {
  await Promise.all([load(), table.value?.reload()])
}

const osmDataMissing = computed(() => osmStatus(country)?.hasData === false)

const { actionPending, actionError, actionStarted, retryBucket, forceStage, retryItem, itemKey } = useCountryStatusActions(
  country, refresh, () => !!osmStatus(country)?.requestedAt, () => osmDataMissing.value,
)

watch(() => route.fullPath, () => {
  actionError.value = null
  actionStarted.value = null
})

function stageLabel({ stage, lang }: StageSelection): string {
  return lang ? t('settings.stages.translationTo', { lang: lang.toUpperCase() }) : t(`settings.stages.${stage}`)
}

function isSelected(item: StageSelection): boolean {
  return item.stage === selection.value.stage && item.lang === selection.value.lang
}

const enabled = computed(() => source.value?.enabled === true)
const llmMaxPerRun = computed(() => automation.value && (automation.value.llmMaxPerRun ?? automation.value.llmMaxPerRunDefault))
const canForce = computed(() => enabled.value
  && (selection.value.stage === 'crawl' || (selection.value.stage === 'llm' && llmMaxPerRun.value !== null)))
const forceLimit = computed(() => {
  if (selection.value.stage !== 'llm' || llmMaxPerRun.value === null) return null
  return llmMaxPerRun.value < counts.value.total ? llmMaxPerRun.value : null
})
const forceLabel = computed(() => {
  if (selection.value.stage === 'crawl') return t('settings.country.crawlNow')
  return forceLimit.value === null
    ? t('settings.country.force')
    : t('settings.country.forceLimited', { limit: forceLimit.value.toLocaleString(locale.value) })
})

const mainAction = computed(() => {
  const { stage, bucket } = selection.value
  // Without the LLM limit the label could not say how much one run handles.
  if (!enabled.value || (stage === 'llm' && llmMaxPerRun.value === null)) return null
  if ((bucket !== 'open' && bucket !== 'error') || counts.value[bucket] === 0) return null
  const count = counts.value[bucket]
  const osmImport = stage === 'osm' && osmDataMissing.value
  const key = osmImport ? 'requestOsmImport' : bucket === 'error' ? 'retryErrors' : 'processOpen'
  const limit = osmImport ? null : runLimit(stage, bucket, llmMaxPerRun.value ?? 0)
  const limited = limit !== null && limit < count
  return {
    bucket,
    label: t(`settings.country.${key}${limited ? 'Limited' : ''}`, {
      count: count.toLocaleString(locale.value),
      limit: (limit ?? count).toLocaleString(locale.value),
    }, count),
  }
})

async function forceAll(): Promise<void> {
  const { stage } = selection.value
  if (stage !== 'crawl' && stage !== 'llm') return
  const confirmed = await askConfirmation(
    t(`settings.country.forceConfirm.${forceLimit.value === null ? stage : 'llmLimited'}`, {
      country: name.value,
      count: counts.value.total.toLocaleString(locale.value),
      limit: (forceLimit.value ?? 0).toLocaleString(locale.value),
    }),
    { title: t(`settings.country.${stage === 'crawl' ? 'crawlTitle' : 'forceTitle'}`), confirm: forceLabel.value },
  )
  if (confirmed) await forceStage(stage)
}

onMounted(async () => {
  void loadSources()
  void loadAutomation()
  snapshots.value = await runHistory(fetchStatusSnapshots, 'settings.dailySnapshots.loadError') ?? null
})
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-1">
      <NuxtLink to="/settings/countries" class="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft class="h-4 w-4" /> {{ $t('settings.nav.countries') }}
      </NuxtLink>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl font-bold">
          {{ name }}
          <ShadcnBadge v-if="source && !source.enabled" variant="outline" class="align-middle">{{ $t('settings.countries.inactive') }}</ShadcnBadge>
        </h1>
        <ShadcnButton type="button" variant="outline" size="sm" :disabled="pending" @click="refresh">
          <Loader2 v-if="pending" class="h-4 w-4 animate-spin" />
          <RefreshCw v-else class="h-4 w-4" />
          {{ $t('settings.refresh') }}
        </ShadcnButton>
      </div>
    </div>

    <SettingsCountryRunStatus :country="country" @finished="refresh" />

    <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    <p v-if="sourcesError" role="alert" class="text-sm text-destructive">{{ sourcesError }}</p>
    <p v-if="automationError" role="alert" class="text-sm text-destructive">{{ automationError }}</p>
    <p v-if="source && !source.enabled" class="text-sm text-muted-foreground">{{ $t('settings.country.inactiveHint') }}</p>
    <p v-if="sources && !source" class="py-12 text-center text-sm text-muted-foreground">{{ $t('settings.country.unknown') }}</p>
    <div v-else-if="!status && pending" class="flex justify-center py-12">
      <Loader2 class="h-6 w-6 animate-spin text-muted-foreground" />
    </div>

    <template v-else-if="status">
      <nav :aria-label="$t('settings.country.stages')" class="grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        <NuxtLink
          v-for="item in stages"
          :key="`${item.stage}:${item.lang ?? ''}`"
          :to="{ query: countrySelectionQuery(item) }"
          :aria-current="isSelected(item) ? 'true' : undefined"
          class="space-y-2 rounded-lg border p-3 outline-none hover:bg-hover focus-visible:ring-3 focus-visible:ring-ring/50"
          :class="{ 'border-primary ring-1 ring-primary': isSelected(item) }"
        >
          <span class="block text-sm font-semibold">{{ stageLabel(item) }}</span>
          <SettingsStatusSummary :counts="stageCounts(country, item)" />
        </NuxtLink>
      </nav>

      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>{{ stageLabel(selection) }}</ShadcnCardTitle>
          <p v-if="selection.stage === 'osm'" class="text-sm text-muted-foreground">
            <template v-if="osmStatus(country)?.requestedAt">{{ $t('settings.osmImport.pending', { at: formatBatchDate(osmStatus(country)!.requestedAt) }) }}</template>
            <template v-else-if="osmDataMissing">{{ $t('settings.osmImport.noData') }}</template>
            <template v-else-if="osmStatus(country)?.hasData">{{ $t('settings.osmImport.imported') }}</template>
          </p>
        </ShadcnCardHeader>
        <ShadcnCardContent class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <nav :aria-label="$t('settings.country.states')" class="flex flex-wrap gap-2">
              <ShadcnButton v-for="bucket in stageBuckets(selection.stage)" :key="bucket" as-child size="sm" :variant="selection.bucket === bucket ? 'secondary' : 'outline'">
                <NuxtLink :to="{ query: countrySelectionQuery({ ...selection, bucket }) }" :aria-current="selection.bucket === bucket ? 'true' : undefined">
                  {{ $t(`settings.buckets.${bucket}`) }}
                  <span class="tabular-nums">{{ counts[bucket].toLocaleString(locale) }}</span>
                </NuxtLink>
              </ShadcnButton>
            </nav>
            <div class="flex flex-wrap gap-2">
              <ShadcnButton v-if="canForce" type="button" variant="outline" size="sm" :disabled="actionPending !== null" @click="forceAll">
                <Loader2 v-if="actionPending === 'force'" class="h-4 w-4 animate-spin" />
                {{ forceLabel }}
              </ShadcnButton>
              <ShadcnButton v-if="mainAction" type="button" size="sm" class="h-auto min-h-8 shrink whitespace-normal" :disabled="actionPending !== null" @click="retryBucket(selection, mainAction.bucket)">
                <Loader2 v-if="actionPending === 'bulk'" class="h-4 w-4 animate-spin" />
                {{ mainAction.label }}
              </ShadcnButton>
            </div>
          </div>
          <p v-if="actionError" role="alert" class="text-sm text-destructive">{{ actionError }}</p>
          <p v-else-if="actionStarted" role="status" class="text-sm text-success">{{ actionStarted }}</p>

          <SettingsStatusTable
            ref="table"
            :key="`${selection.stage}:${selection.lang ?? ''}:${selection.bucket}`"
            :country="country"
            :selection="selection"
            :action-pending="actionPending"
            :item-key="itemKey"
            :retryable="enabled && !(selection.stage === 'osm' && osmDataMissing)"
            @retry="(item) => retryItem(selection, item)"
          />
        </ShadcnCardContent>
      </ShadcnCard>

      <p v-if="historyError" role="alert" class="text-sm text-destructive">{{ historyError }}</p>
      <SettingsDailyStatusSnapshot v-if="snapshots" :country="country" :stage="selection.stage" :lang="selection.lang" :snapshots="snapshots" />
    </template>
  </div>
</template>
