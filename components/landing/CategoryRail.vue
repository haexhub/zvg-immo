<script setup lang="ts">
import { useResizeObserver, useScroll } from '@vueuse/core'
import { ArrowRight, ChevronLeft, ChevronRight } from '@lucide/vue'

defineProps<{
  title: string
  subtitle?: string
  /** Search-page target for this category — makes the title a link when set. */
  to?: { path: string; query?: Record<string, string> }
}>()

const track = useTemplateRef<HTMLElement>('track')
const { arrivedState, measure } = useScroll(track, { offset: { left: 8, right: 8 } })
useResizeObserver(track, () => measure())

function page(direction: 1 | -1): void {
  const el = track.value
  if (!el) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollBy({ left: direction * el.clientWidth, behavior: reduced ? 'auto' : 'smooth' })
}
</script>

<template>
  <section class="py-5">
    <div class="mb-3 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold">
          <NuxtLink v-if="to" :to="to" :title="$t('landing.rails.showAll')" class="group/title inline-flex items-center gap-2">
            {{ title }}
            <span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted transition-colors group-hover/title:bg-foreground/15">
              <ArrowRight class="size-4" />
            </span>
          </NuxtLink>
          <template v-else>{{ title }}</template>
        </h2>
        <p v-if="subtitle" class="text-sm text-muted-foreground">{{ subtitle }}</p>
      </div>
      <!-- Phones swipe. Hidden when every card fits. -->
      <div v-if="!(arrivedState.left && arrivedState.right)" class="hidden shrink-0 gap-1.5 sm:flex">
        <ShadcnButton variant="secondary" size="none" type="button" class="haex-dense size-8 justify-center rounded-full" :aria-label="$t('landing.rails.back')" :disabled="arrivedState.left" @click="page(-1)">
          <ChevronLeft class="size-4" />
        </ShadcnButton>
        <ShadcnButton variant="secondary" size="none" type="button" class="haex-dense size-8 justify-center rounded-full" :aria-label="$t('landing.rails.forward')" :disabled="arrivedState.right" @click="page(1)">
          <ChevronRight class="size-4" />
        </ShadcnButton>
      </div>
    </div>
    <!-- The padding leaves room for the focus ring of the cards. -->
    <div
      ref="track"
      class="-mx-1 -mt-1 grid snap-x snap-mandatory scroll-px-1 grid-flow-col gap-3 overflow-x-auto p-1 [--cards:2] [scrollbar-width:none] auto-cols-[calc((100%-(var(--cards)-1)*var(--spacing)*3)/var(--cards))] sm:[--cards:3] md:[--cards:4] lg:[--cards:5] xl:[--cards:6] 2xl:[--cards:7] *:snap-start"
    >
      <slot />
    </div>
  </section>
</template>
