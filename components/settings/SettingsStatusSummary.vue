<script setup lang="ts">
import type { StatusCounts } from '~/composables/settings/useSettingsStatusOverview'

/** Status bar with the one number that matters most: failures, else open work. */
const props = defineProps<{ counts: StatusCounts }>()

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
    <span class="block text-xs" :class="counts.error > 0 ? 'font-medium text-destructive' : 'text-muted-foreground'">{{ summary }}</span>
  </span>
</template>
