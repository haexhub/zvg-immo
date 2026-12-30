<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import type { StatusCounts } from '~/composables/settings/useSettingsStatusOverview'
import type { CrawlActivity } from '~/server/utils/crawl-activity'

/** Status bar with the one number that matters most: failures, else open work. */
const props = defineProps<{ counts: StatusCounts, activity?: CrawlActivity }>()

const { t, locale } = useI18n()

const summary = computed(() => {
  const { error, open, pending, total } = props.counts
  const text = (key: string, n: number) => t(`settings.statusSummary.${key}`, { count: n.toLocaleString(locale.value) })
  if (total === 0) return t('settings.statusSummary.empty')
  if (error > 0) return text('error', error)
  if (open > 0) return text('open', open)
  if (pending > 0) return text('pending', pending)
  return t('settings.statusSummary.done')
})
</script>

<template>
  <span class="block space-y-1.5">
    <SettingsStatusBar :counts="counts" />
    <span v-if="activity" class="flex items-center gap-1 text-xs" :class="activity === 'running' ? 'text-info' : 'text-muted-foreground'">
      <Loader2 v-if="activity === 'running'" class="h-3 w-3 animate-spin" />
      {{ $t(`settings.statusSummary.${activity}`) }}
    </span>
    <span v-else class="block text-xs" :class="counts.error > 0 ? 'font-medium text-destructive' : 'text-muted-foreground'">{{ summary }}</span>
  </span>
</template>
