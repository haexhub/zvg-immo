<script setup lang="ts">
// Shared trigger + container for one segment of the Airbnb-style search bar
// (see SearchBar.vue). A fixed-width floating Popover has nowhere to go on a
// narrow viewport and ends up clipped off the edge of the screen, so below
// the `md` breakpoint this renders the same content as a fullscreen bottom
// Sheet instead.
import { useMediaQuery } from '@vueuse/core'

const props = defineProps<{
  label: string
  summary: string
  align?: 'start' | 'end'
  // Collapsed header (see useHeaderCompact): the segment drops its label line
  // and shrinks to a single-line button instead of a full-width input field.
  compact?: boolean
  // Whether `summary` holds a real selection or just its placeholder — the
  // compact button has no room for a placeholder and falls back to `label`.
  hasValue?: boolean
  // Popover width (Tailwind width class) — Properties needs more room than
  // Location/Environment for its two-column number ranges and multi-selects.
  contentClass?: string
}>()

const open = defineModel<boolean>('open', { required: true })
// ssrWidth assumes desktop for the server render (this component's prior,
// popover-only behavior) — cuts the hydration mismatch on desktop, where
// SSR and client now agree; mobile still corrects itself right after mount.
const isDesktop = useMediaQuery('(min-width: 768px)', { ssrWidth: 1280 })

const triggerClass = computed(() => [
  'block min-w-0 rounded-full',
  // Three full-width segments leave ~85px of text each on a 390px phone, so the
  // large state keeps the tighter padding until there's room for it.
  props.compact ? 'max-w-40 px-2.5 py-2.5 sm:px-4' : 'flex-1 px-3 py-3 first:pl-4 sm:px-8 sm:first:pl-8',
])
const compactText = computed(() => (props.hasValue ? props.summary : props.label))
</script>

<template>
  <ShadcnPopover v-if="isDesktop" v-model:open="open">
    <ShadcnPopoverTrigger as-child>
      <ShadcnButton
        variant="plain"
        size="none"
        type="button"
        :class="[triggerClass, open ? 'bg-background shadow-lg' : 'hover:bg-foreground/5']"
      >
        <span v-if="compact" class="block truncate text-sm font-semibold">{{ compactText }}</span>
        <template v-else>
          <span class="block truncate text-xs font-semibold sm:text-sm">{{ label }}</span>
          <span class="block truncate text-xs text-muted-foreground sm:text-sm">{{ summary }}</span>
        </template>
      </ShadcnButton>
    </ShadcnPopoverTrigger>
    <ShadcnPopoverContent :side-offset="8" :class="contentClass ?? 'w-lg p-5'" :align="align ?? 'start'">
      <slot />
    </ShadcnPopoverContent>
  </ShadcnPopover>

  <ShadcnSheet v-else v-model:open="open">
    <ShadcnSheetTrigger as-child>
      <ShadcnButton
        variant="plain"
        size="none"
        type="button"
        :class="[triggerClass, open ? 'bg-background shadow-lg' : 'hover:bg-foreground/5']"
      >
        <span v-if="compact" class="block truncate text-sm font-semibold">{{ compactText }}</span>
        <template v-else>
          <span class="block truncate text-xs font-semibold sm:text-sm">{{ label }}</span>
          <span class="block truncate text-xs text-muted-foreground sm:text-sm">{{ summary }}</span>
        </template>
      </ShadcnButton>
    </ShadcnSheetTrigger>
    <ShadcnSheetContent :close-label="$t('common.close')" side="bottom" class="h-dvh max-h-dvh w-full gap-0 rounded-none border-t-0 p-0">
      <ShadcnSheetHeader class="border-b">
        <ShadcnSheetTitle>{{ label }}</ShadcnSheetTitle>
      </ShadcnSheetHeader>
      <div class="min-h-0 flex-1 overflow-y-auto p-5">
        <slot />
      </div>
    </ShadcnSheetContent>
  </ShadcnSheet>
</template>
