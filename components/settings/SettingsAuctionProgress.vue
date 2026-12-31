<script setup lang="ts">
// One auction's place in a run: the step it is on, or why it is on none.
import { Check, CircleDashed, Loader2, Minus, X } from '@lucide/vue'
import type { ActiveAuction, ActivityState, ActivityStep } from '~/server/utils/auction-activity'

const props = defineProps<{
  stage: 'crawl' | 'llm'
  item?: ActiveAuction
  state?: ActivityState
  /** When the data was fetched, for the time spent on the step. */
  now: number
}>()

const { t } = useI18n()

const STEPS: Record<'crawl' | 'llm', ActivityStep[]> = {
  crawl: ['detail', 'documents', 'photos', 'saving'],
  llm: ['documents', 'reading', 'llm', 'saving'],
}
const STATES = {
  waiting: { icon: CircleDashed, color: 'text-muted-foreground' },
  unplanned: { icon: Minus, color: 'text-muted-foreground' },
  done: { icon: Check, color: 'text-success' },
  failed: { icon: X, color: 'text-destructive' },
}

const step = computed(() => {
  const item = props.item
  if (!item) return ''
  const label = t(`settings.progress.steps.${item.step}`, { model: item.model ?? '' })
  const rejected = item.rejections ? ` (${t('settings.progress.rejections', item.rejections)})` : ''
  return `${STEPS[props.stage].indexOf(item.step) + 1}/${STEPS[props.stage].length} ${label}${rejected}`
})
const seconds = computed(() => props.item ? Math.max(0, Math.round((props.now - Date.parse(props.item.since)) / 1000)) : 0)
</script>

<template>
  <span v-if="item" class="flex items-center gap-1.5 text-xs">
    <Loader2 class="h-3.5 w-3.5 shrink-0 animate-spin text-info" />
    <span>{{ step }}</span>
    <span class="whitespace-nowrap tabular-nums text-muted-foreground">· {{ $t('settings.progress.seconds', { seconds }) }}</span>
  </span>
  <span v-else-if="state" class="flex items-center gap-1.5 text-xs" :class="STATES[state].color">
    <component :is="STATES[state].icon" class="h-3.5 w-3.5 shrink-0" />
    {{ $t(`settings.progress.states.${state}`) }}
  </span>
  <span v-else class="text-xs text-muted-foreground">–</span>
</template>
