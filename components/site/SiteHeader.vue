<script setup lang="ts">
import { Menu } from '@lucide/vue'

const props = withDefaults(defineProps<{
  // /search keeps header and search bar at full size on scroll — see layouts/search.vue.
  collapsible?: boolean
}>(), { collapsible: true })

const mobileOpen = ref(false)

// The header survives navigation within a layout; a followed menu link must not
// leave the sheet over the next page.
const route = useRoute()
watch(() => route.path, () => { mobileOpen.value = false })

// Airbnb-style collapsing header: brand row plus a search row that hosts the
// large SearchBar (filled via the #search slot by layouts/landing.vue and
// layouts/search.vue). Scrolling down turns the bar into its compact form (see
// useHeaderCompact) and moves it up into the brand row; on phones, where the
// two don't fit side by side, it stays below. Unless `collapsible` is false,
// in which case the header never leaves its large form.
//
// The outer element keeps the full height in both forms. If the page moved up
// when the header collapses, the scroll position would fall below the
// threshold again and the header would flip back and forth.
const compact = useHeaderCompact()
const headerRef = ref<HTMLElement>()

// The scroll container differs per surface: the landing page scrolls the
// window, /search scrolls its results pane inside a fixed-height layout.
// Scroll events don't bubble but they do capture, so a single document-level
// capturing listener sees both — no page has to report its scroll position.
const COMPACT_FROM = 32
function handleScroll(event: Event): void {
  const target = event.target
  // Scrolling inside a search popover (or the menu sheet) must not collapse
  // the header out from under the user.
  if (target instanceof Node && headerRef.value?.contains(target)) return
  // Popovers and sheets are rendered outside the header.
  if (target instanceof Element && target.closest('[role="dialog"], [data-reka-popper-content-wrapper]')) return
  if (target === document || target === window) {
    compact.value = window.scrollY > COMPACT_FROM
    return
  }
  if (!(target instanceof HTMLElement)) return
  // The landing rails scroll horizontally — their scrollTop stays 0 and would
  // otherwise re-expand the header halfway down the page.
  if (target.scrollHeight <= target.clientHeight) return
  compact.value = target.scrollTop > COMPACT_FROM
}

onMounted(() => {
  // Shared state, so a scrolled-down landing page must not leak its collapsed
  // header into the next surface that mounts a non-collapsing one.
  if (!props.collapsible) {
    compact.value = false
    return
  }
  // Covers a back-navigation into an already scrolled page.
  compact.value = window.scrollY > COMPACT_FROM
  document.addEventListener('scroll', handleScroll, { capture: true, passive: true })
})
onBeforeUnmount(() => {
  document.removeEventListener('scroll', handleScroll, { capture: true })
  compact.value = false
})
</script>

<template>
  <div class="pointer-events-none sticky top-0 z-40 shrink-0" :class="$slots.search ? 'h-39' : 'h-16'">
    <header
      ref="headerRef"
      class="pointer-events-auto relative border-b bg-background bg-linear-to-b from-background to-muted/50 transition-[height] duration-200 motion-reduce:transition-none"
      :class="!$slots.search ? 'h-16' : compact ? 'h-29 md:h-16' : 'h-39'"
    >
      <div class="flex h-16 items-center gap-4 px-4 sm:px-6">
        <NuxtLink to="/" class="flex items-center gap-2 font-bold tracking-tight shrink-0">
          <SiteImmoHammerLogo class="h-8 w-8 text-amber-500" />
          {{ $t('nav.brand') }}
        </NuxtLink>

        <ShadcnSheet v-model:open="mobileOpen">
          <ShadcnSheetTrigger as-child class="ml-auto">
            <ShadcnButton variant="secondary" size="icon" class="rounded-full" :aria-label="$t('nav.menu')">
              <Menu class="h-5 w-5" />
            </ShadcnButton>
          </ShadcnSheetTrigger>
          <ShadcnSheetContent :close-label="$t('common.close')" side="right" class="w-72">
            <ShadcnSheetHeader>
              <ShadcnSheetTitle>{{ $t('nav.brand') }}</ShadcnSheetTitle>
            </ShadcnSheetHeader>
            <div class="px-4 pt-4">
              <AuthStatus class="flex-col items-stretch gap-2 *:justify-center" />
            </div>
            <SiteLegalLinks class="mt-auto justify-center p-4" />
          </ShadcnSheetContent>
        </ShadcnSheet>
      </div>

      <!-- Lies over the brand row when compact, so only the bar takes clicks. -->
      <div
        v-if="$slots.search"
        class="pointer-events-none absolute inset-x-0 px-4 transition-[top] duration-200 *:pointer-events-auto motion-reduce:transition-none"
        :class="compact ? 'top-16 md:top-2' : 'top-16'"
      >
        <slot name="search" />
      </div>
    </header>
  </div>
</template>
