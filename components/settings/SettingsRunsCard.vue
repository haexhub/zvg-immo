<script setup lang="ts">
import { Loader2, Play, RefreshCw } from '@lucide/vue'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { runProgress, SETTINGS_RUNS, type SettingsRunKey } from '~/lib/settings-runs'

const { t, locale } = useI18n()
const { llmBatchJobs, llmBatchJobsPending, llmBatchJobsError, formatBatchDate, loadLlmBatchJobs, startProgressPolling, isRunBusy } = useSettingsTaskOverview()
const { pending: startPending, error: startError, run: runStart } = useSettingsAction()
const starting = ref<SettingsRunKey | null>(null)
const alreadyRunning = ref(false)

const rows = computed(() => SETTINGS_RUNS.map((run) => {
  const status = llmBatchJobs.value?.[run.status] ?? null
  const running = status?.status === 'running'
  const state = !status ? 'unknown' : running ? 'running' : status.lastError ? 'failed' : status.lastWarning || status.lastLlmError ? 'warning' : status.finishedAt ? 'finished' : 'never'
  return {
    key: run.key,
    start: 'start' in run ? run.start : null,
    byCountry: 'byCountry' in run,
    status,
    running,
    state,
    progress: running ? runProgress(run, status?.progress) : null,
  }
}))

// A skipped import stores an empty result.
function hasResult(status: { lastResult: Record<string, any> | null }): boolean {
  return Object.keys(status.lastResult ?? {}).length > 0
}

function resultText(key: SettingsRunKey, result: Record<string, any>): string {
  const params = Object.fromEntries(Object.entries(result).map(([name, value]) => [name, Number(value).toLocaleString(locale.value)]))
  return t(`settings.runs.result.${key}`, params)
}

async function start(key: SettingsRunKey, endpoint: string): Promise<void> {
  starting.value = key
  alreadyRunning.value = false
  await runStart(async () => {
    const { started } = await $fetch<{ started: boolean }>(endpoint, { method: 'POST', body: {} })
    alreadyRunning.value = !started
    startProgressPolling(started ? key : undefined)
    await loadLlmBatchJobs()
  }, 'settings.runs.startError')
  starting.value = null
}

const STATE_CLASS: Record<string, string> = {
  running: 'text-info border-info/40',
  failed: 'text-destructive border-destructive/40',
  warning: 'text-warning border-warning/40',
  finished: 'text-success border-success/40',
}
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.runs.title') }}</ShadcnCardTitle>
      <ShadcnCardAction>
        <ShadcnButton type="button" variant="outline" size="sm" :disabled="llmBatchJobsPending" @click="loadLlmBatchJobs">
          <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': llmBatchJobsPending }" />
          <span class="max-sm:sr-only">{{ $t('settings.refresh') }}</span>
        </ShadcnButton>
      </ShadcnCardAction>
    </ShadcnCardHeader>
    <ShadcnCardContent class="space-y-3">
      <p v-if="llmBatchJobsError" role="alert" class="text-sm text-destructive">{{ llmBatchJobsError }}</p>
      <p v-if="startError" role="alert" class="text-sm text-destructive">{{ startError }}</p>
      <p v-if="alreadyRunning" role="status" class="text-sm text-muted-foreground">{{ $t('settings.geoMetrics.alreadyRunning') }}</p>
      <ul class="divide-y rounded-lg border">
        <li v-for="row in rows" :key="row.key" class="grid gap-x-4 gap-y-2 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_8rem] md:items-start">
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-medium">{{ $t(`settings.runs.names.${row.key}`) }}</span>
              <ShadcnBadge variant="outline" :class="STATE_CLASS[row.state] ?? 'text-muted-foreground'">{{ $t(`settings.runs.states.${row.state}`) }}</ShadcnBadge>
            </div>
            <p class="text-xs text-muted-foreground">{{ $t(`settings.runs.descriptions.${row.key}`) }}</p>
          </div>

          <div class="min-w-0 space-y-1.5 text-sm">
            <template v-if="row.running">
              <p class="text-muted-foreground">{{ $t('settings.runs.since', { at: formatBatchDate(row.status!.startedAt) }) }}</p>
              <template v-if="row.progress">
                <ShadcnProgress :model-value="row.progress.percent" :aria-label="$t(`settings.runs.names.${row.key}`)" />
                <p class="text-xs tabular-nums text-muted-foreground">
                  {{ $t('settings.runs.progress', { done: row.progress.done.toLocaleString(locale), total: row.progress.total.toLocaleString(locale) }) }}
                </p>
              </template>
            </template>
            <template v-else-if="row.status?.finishedAt">
              <p class="text-muted-foreground">{{ $t('settings.runs.finishedAt', { at: formatBatchDate(row.status.finishedAt) }) }}</p>
              <!-- After a failure the stored result still belongs to the run before it. -->
              <p v-if="hasResult(row.status) && !row.status.lastError">{{ resultText(row.key, row.status.lastResult!) }}</p>
            </template>
            <SettingsMessageDetails v-if="row.status?.lastError" :text="row.status.lastError" variant="error" />
            <SettingsMessageDetails v-if="row.status?.lastWarning" :text="row.status.lastWarning" variant="warning" />
            <SettingsMessageDetails v-if="row.status?.lastLlmError" :text="$t('settings.runs.lastLlmError', { message: row.status.lastLlmError })" variant="error" />
          </div>

          <div class="md:text-right">
            <ShadcnButton v-if="row.start" type="button" variant="outline" size="sm" :disabled="startPending || !row.status || isRunBusy(row.key)" @click="start(row.key, row.start)">
              <Loader2 v-if="starting === row.key" class="h-4 w-4 animate-spin" />
              <Play v-else class="h-4 w-4" />
              {{ $t('settings.runs.start') }}
            </ShadcnButton>
            <ShadcnButton v-else-if="row.byCountry" as-child variant="outline" size="sm">
              <NuxtLink to="/settings/countries">{{ $t('settings.runs.byCountry') }}</NuxtLink>
            </ShadcnButton>
          </div>
        </li>
      </ul>
    </ShadcnCardContent>
  </ShadcnCard>
</template>
