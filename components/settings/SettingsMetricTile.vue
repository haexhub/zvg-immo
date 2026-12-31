<script setup lang="ts">
import { CircleAlert, CircleCheck, TriangleAlert } from '@lucide/vue'
import type { OpsLevel } from '~/lib/ops-thresholds'

defineProps<{
  label: string
  /** null: the figure could not be read. */
  value: string | null
  detail?: string
  level?: OpsLevel | null
}>()

const LEVELS = {
  ok: { icon: CircleCheck, color: 'text-success' },
  warning: { icon: TriangleAlert, color: 'text-warning' },
  critical: { icon: CircleAlert, color: 'text-destructive' },
}
</script>

<template>
  <div class="space-y-1 rounded-lg border p-4">
    <p class="text-sm text-muted-foreground">{{ label }}</p>
    <p class="text-2xl font-bold tabular-nums">{{ value ?? $t('settings.dashboard.unavailable') }}</p>
    <p v-if="detail" class="text-xs text-muted-foreground">{{ detail }}</p>
    <p v-if="level" class="flex items-center gap-1.5 text-xs" :class="LEVELS[level].color">
      <component :is="LEVELS[level].icon" class="h-3.5 w-3.5" />
      {{ $t(`settings.dashboard.levels.${level}`) }}
    </p>
  </div>
</template>
