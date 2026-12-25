<script setup lang="ts">
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-vue-next'
import { fetchStatusSnapshots } from '~/composables/settings/fetchCountryStatusOverview'
import { useCountrySources } from '~/composables/settings/useCountrySources'
import { useCountryStatus } from '~/composables/settings/useCountryStatus'
import { useCountryStatusActions } from '~/composables/settings/useCountryStatusActions'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { DailyStatusSnapshot, StatusBucket } from '~/composables/settings/useSettingsStatusOverview'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { countrySelectionQuery, countryStages, mostUrgentBucket, parseCountrySelection, stageBuckets, type StageSelection } from '~/lib/settings-status'

// Without the key two countries would share one instance and its running polls.
definePageMeta({ layout: 'settings', key: (route) => route.path })

const route = useRoute()
const country = String(route.params.country).toLowerCase()
const { t, locale } = useI18n()
const countryLabel = useCountryLabel()
const { formatBatchDate } = useSettingsTaskOverview()
const { status, pending, error, load, ensureLoaded, osmStatus, stageCounts } = useCountryStatus()
const { sources, error: sourcesError, load: loadSources } = useCountrySources()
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

async function refresh(): Promise<void> {
  await Promise.all([load(), table.value?.reload()])
}

const { actionPending, actionError, actionStarted, retryBucket, forceStage, retryItem, itemKey } = useCountryStatusActions(
  country, refresh, () => !!osmStatus(country)?.requestedAt,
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

const mainAction = computed(() => {
  const { stage, bucket } = selection.value
  if ((bucket !== 'open' && bucket !== 'error') || counts.value[bucket] === 0) return null
  const count = counts.value[bucket]
  const key = stage === 'osm' && bucket === 'error' ? 'requestOsmImport' : bucket === 'error' ? 'retryErrors' : 'processOpen'
  return { bucket, label: t(`settings.country.${key}`, { count: count.toLocaleString(locale.value) }, count) }
})

async function forceAll(): Promise<void> {
  const { stage } = selection.value
  if (stage !== 'crawl' && stage !== 'llm') return
  const confirmed = await askConfirmation(
    t(`settings.country.forceConfirm.${stage}`, { country: name.value, count: counts.value.total.toLocaleString(locale.value) }),
    { title: t('settings.country.forceTitle'), confirm: t('settings.country.force') },
  )
  if (confirmed) await forceStage(stage)
}

onMounted(async () => {
  void ensureLoaded()
  void loadSources()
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
          <Badge v-if="source && !source.enabled" variant="outline" class="align-middle">{{ $t('settings.countries.inactive') }}</Badge>
        </h1>
        <Button type="button" variant="outline" size="sm" :disabled="pending" @click="refresh">
          <Loader2 v-if="pending" class="h-4 w-4 animate-spin" />
          <RefreshCw v-else class="h-4 w-4" />
          {{ $t('settings.refresh') }}
        </Button>
      </div>
    </div>

    <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    <p v-if="sourcesError" role="alert" class="text-sm text-destructive">{{ sourcesError }}</p>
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
          class="space-y-2 rounded-lg border p-3 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          :class="{ 'border-primary ring-1 ring-primary': isSelected(item) }"
        >
          <span class="block text-sm font-semibold">{{ stageLabel(item) }}</span>
          <SettingsStatusSummary :counts="stageCounts(country, item)" />
        </NuxtLink>
      </nav>

      <Card>
        <CardHeader>
          <CardTitle>{{ stageLabel(selection) }}</CardTitle>
          <p v-if="selection.stage === 'osm'" class="text-sm text-muted-foreground">
            <template v-if="osmStatus(country)?.requestedAt">{{ $t('settings.osmImport.pending', { at: formatBatchDate(osmStatus(country)!.requestedAt) }) }}</template>
            <template v-else>{{ $t('settings.osmImport.rawRowCount', { count: (osmStatus(country)?.rowCount ?? 0).toLocaleString(locale) }) }}</template>
          </p>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <nav :aria-label="$t('settings.country.states')" class="flex flex-wrap gap-2">
              <Button v-for="bucket in stageBuckets(selection.stage)" :key="bucket" as-child size="sm" :variant="selection.bucket === bucket ? 'secondary' : 'outline'">
                <NuxtLink :to="{ query: countrySelectionQuery({ ...selection, bucket }) }" :aria-current="selection.bucket === bucket ? 'true' : undefined">
                  {{ $t(`settings.buckets.${bucket}`) }}
                  <span class="tabular-nums">{{ counts[bucket].toLocaleString(locale) }}</span>
                </NuxtLink>
              </Button>
            </nav>
            <div class="flex flex-wrap gap-2">
              <Button v-if="selection.stage === 'crawl' || selection.stage === 'llm'" type="button" variant="outline" size="sm" :disabled="actionPending !== null" @click="forceAll">
                <Loader2 v-if="actionPending === 'force'" class="h-4 w-4 animate-spin" />
                {{ $t('settings.country.force') }}
              </Button>
              <Button v-if="mainAction" type="button" size="sm" class="h-auto min-h-8 shrink whitespace-normal" :disabled="actionPending !== null" @click="retryBucket(selection, mainAction.bucket)">
                <Loader2 v-if="actionPending === 'bulk'" class="h-4 w-4 animate-spin" />
                {{ mainAction.label }}
              </Button>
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
            @retry="(item) => retryItem(selection, item)"
          />
        </CardContent>
      </Card>

      <p v-if="historyError" role="alert" class="text-sm text-destructive">{{ historyError }}</p>
      <SettingsDailyStatusSnapshot v-if="snapshots" :country="country" :stage="selection.stage" :lang="selection.lang" :snapshots="snapshots" />
    </template>
  </div>
</template>
