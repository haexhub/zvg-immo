<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { useCrawlActivity } from '~/composables/settings/useCrawlActivity'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'

/** Live state of one country's crawl; the counts around it only load on request. */
const props = defineProps<{ country: string }>()
const emit = defineEmits<{ finished: [] }>()

const { locale } = useI18n()
const { llmBatchJobs, loadLlmBatchJobs } = useSettingsTaskOverview()
// Watched per country below, not once every country is done.
const { activity } = useCrawlActivity(() => {})
const state = computed(() => activity.value[props.country])

// On every activity tick, not once: the first answer can still be the cached
// idle one, and then nothing else would ask again.
watch(activity, () => { if (state.value && state.value !== 'queued') void loadLlmBatchJobs() })
watch(state, (next, before) => {
  // Also into queued: a second run for this country is already waiting. A run
  // that moves between this country's turns has not finished it.
  const inRun = (value: typeof next) => value === 'running' || value === 'waiting'
  if (inRun(before) ? !inRun(next) : before && !next) emit('finished')
})

const progress = computed(() => {
  const enrich = llmBatchJobs.value?.enrichStatus
  if (!state.value || state.value === 'queued' || enrich?.status !== 'running') return null
  const entry = enrich.progressByCountry?.[props.country]
  const done = Number(entry?.archivedDone ?? 0)
  const total = Number(entry?.archivedTotal ?? 0)
  // Entries outlive their run (restart, abort): only one reported since this
  // status started counts.
  const current = Number(entry?.reportedAt ?? 0) >= Date.parse(enrich.startedAt ?? '')
  return current && done < total ? { done, total, percent: Math.round((done / total) * 100) } : null
})
</script>

<template>
  <div v-if="state" role="status" class="space-y-1.5 rounded-lg border p-3 text-sm">
    <p class="flex items-center gap-2" :class="state === 'running' ? 'text-info' : 'text-muted-foreground'">
      <Loader2 v-if="state === 'running'" class="h-4 w-4 animate-spin" />
      {{ $t(`settings.country.crawlState.${state}`) }}
    </p>
    <template v-if="progress">
      <ShadcnProgress :model-value="progress.percent" :aria-label="$t(`settings.country.crawlState.${state}`)" />
      <p class="text-xs tabular-nums text-muted-foreground">
        {{ $t('settings.runs.progress', { done: progress.done.toLocaleString(locale), total: progress.total.toLocaleString(locale) }) }}
      </p>
    </template>
  </div>
</template>
