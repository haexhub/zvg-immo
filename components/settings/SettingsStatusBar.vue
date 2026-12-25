<script setup lang="ts">
import type { HTMLAttributes } from "vue"
import type { StatusCounts } from "~/composables/settings/useSettingsStatusOverview"
import { cn } from "@/lib/utils"
import { STATUS_BUCKETS, statusShare } from "~/lib/settings-status"

// Decorative on purpose: whoever shows a bar also shows its numbers as text.
const props = defineProps<{ counts: StatusCounts; class?: HTMLAttributes["class"] }>()

const COLORS = { done: "bg-success", pending: "bg-info", open: "bg-warning/50", error: "bg-destructive" } as const
const segments = computed(() => STATUS_BUCKETS.filter((bucket) => props.counts[bucket] > 0))
</script>

<template>
  <span
    data-slot="status-bar"
    aria-hidden="true"
    :class="cn('bg-muted flex h-2 w-full gap-px overflow-hidden rounded-full', props.class)"
  >
    <!-- min-w keeps a handful of failures among thousands visible -->
    <span
      v-for="bucket in segments"
      :key="bucket"
      class="min-w-1"
      :class="COLORS[bucket]"
      :style="{ width: `${statusShare(counts, bucket)}%` }"
    />
  </span>
</template>
