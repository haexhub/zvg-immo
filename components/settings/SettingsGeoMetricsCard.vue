<script setup lang="ts">
import { Loader2, RefreshCw } from '@lucide/vue'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { runProgress, SETTINGS_RUNS } from '~/lib/settings-runs'
import type { GeoMetricsStatus } from '~/server/api/settings/geo-metrics.get'
import type { GeoMetricsRebuildResult } from '~/server/api/settings/geo-metrics.post'

const { t, locale } = useI18n()
const { llmBatchJobs, llmBatchJobsError, formatBatchDate, loadLlmBatchJobs, startProgressPolling, isRunBusy } = useSettingsTaskOverview()
const { pending, error: loadError, run: runLoad } = useSettingsAction()
const { pending: rebuildPending, error: rebuildError, run: runRebuild } = useSettingsAction()

const status = ref<GeoMetricsStatus | null>(null)
const alreadyRunning = ref(false)

const steps = (['geoFeatures', 'geoMetrics'] as const).map((key) => SETTINGS_RUNS.find((run) => run.key === key)!)
const busyStep = computed(() => steps.find((step) => isRunBusy(step.key)) ?? null)
const busy = computed(() => busyStep.value !== null)
const progress = computed(() => busyStep.value
  ? runProgress(busyStep.value, llmBatchJobs.value?.[busyStep.value.status]?.progress)
  : null)
const lastError = computed(() => busy.value
  ? null
  : steps.map((step) => llmBatchJobs.value?.[step.status]?.lastError).find(Boolean) ?? null)

async function loadStatus(): Promise<void> {
  const result = await runLoad(() => $fetch<GeoMetricsStatus>('/api/settings/geo-metrics'), 'settings.geoMetrics.loadError')
  if (result) status.value = result
}

async function load(): Promise<void> {
  await Promise.all([loadStatus(), loadLlmBatchJobs()])
}

async function rebuild(): Promise<void> {
  alreadyRunning.value = false
  await runRebuild(async () => {
    const { started } = await $fetch<GeoMetricsRebuildResult>('/api/settings/geo-metrics', { method: 'POST' })
    alreadyRunning.value = !started
    // Refused means a run is on that this page may not have seen yet.
    startProgressPolling(started ? 'geoFeatures' : undefined)
    await loadLlmBatchJobs()
  }, 'settings.geoMetrics.rebuildError')
}

watch(busyStep, (step, before) => {
  // Each finished step changes the counts below.
  void loadStatus()
  // The second step starts right after the first, but the overview may answer
  // in between: without this, polling would stop there.
  if (!step && before?.key === 'geoFeatures' && !llmBatchJobs.value?.geoFeaturesStatus?.lastError) startProgressPolling('geoMetrics')
})
onMounted(load)
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.geoMetrics.title') }}</ShadcnCardTitle>
      <ShadcnCardAction>
        <ShadcnButton
          type="button"
          variant="ghost"
          size="icon-sm"
          :disabled="pending"
          :title="$t('settings.geoMetrics.refresh')"
          @click="load"
        >
          <Loader2 v-if="pending" class="h-4 w-4 animate-spin" />
          <RefreshCw v-else class="h-4 w-4" />
        </ShadcnButton>
      </ShadcnCardAction>
    </ShadcnCardHeader>
    <ShadcnCardContent class="space-y-4">
      <p class="text-sm text-muted-foreground">
        {{ $t('settings.geoMetrics.description') }}
      </p>

      <p v-if="loadError" role="alert" class="text-sm text-destructive">{{ loadError }}</p>
      <p v-if="rebuildError" role="alert" class="text-sm text-destructive">{{ rebuildError }}</p>
      <p v-if="llmBatchJobsError" role="alert" class="text-sm text-destructive">{{ llmBatchJobsError }}</p>
      <p v-if="lastError" role="alert" class="text-sm text-destructive">{{ t('settings.geoMetrics.failed', { message: lastError }) }}</p>
      <p v-if="alreadyRunning" role="status" class="text-sm text-muted-foreground">{{ $t('settings.geoMetrics.alreadyRunning') }}</p>

      <div v-if="busyStep" role="status" class="space-y-1.5 text-sm">
        <p class="font-medium">{{ $t(busyStep.key === 'geoFeatures' ? 'settings.geoMetrics.stepFeatures' : 'settings.geoMetrics.stepMetrics') }}</p>
        <template v-if="progress">
          <ShadcnProgress :model-value="progress.percent" :aria-label="$t(`settings.runs.names.${busyStep.key}`)" />
          <p class="text-xs tabular-nums text-muted-foreground">
            {{ $t('settings.runs.progress', { done: progress.done.toLocaleString(locale), total: progress.total.toLocaleString(locale) }) }}
          </p>
        </template>
        <p class="text-xs text-muted-foreground">{{ $t('settings.geoMetrics.oldValues') }}</p>
      </div>

      <dl v-if="status" class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt class="text-muted-foreground">{{ $t('settings.geoMetrics.geoFeaturesRows') }}</dt>
        <dd>{{ status.geoFeaturesRows.toLocaleString(locale) }}</dd>
        <dt class="text-muted-foreground">{{ $t('settings.geoMetrics.auctionGeoMetricsRows') }}</dt>
        <dd>{{ status.auctionGeoMetricsRows.toLocaleString(locale) }}</dd>
        <template v-if="status.latestEpochCompletedAt">
          <dt class="text-muted-foreground">{{ $t('settings.geoMetrics.latestEpoch') }}</dt>
          <dd>{{ formatBatchDate(status.latestEpochCompletedAt) }}</dd>
        </template>
      </dl>

      <ShadcnButton type="button" variant="outline" size="sm" :disabled="rebuildPending || busy || (!llmBatchJobs && !llmBatchJobsError)" @click="rebuild">
        <Loader2 v-if="rebuildPending || busy" class="h-4 w-4 animate-spin" />
        <RefreshCw v-else class="h-4 w-4" />
        {{ $t('settings.geoMetrics.rebuild') }}
      </ShadcnButton>
    </ShadcnCardContent>
  </ShadcnCard>
</template>
