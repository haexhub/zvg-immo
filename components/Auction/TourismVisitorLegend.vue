<script setup lang="ts">
// A simple on/off toggle, not a picker like AuctionTourismLegend's category
// swatch-list: this layer has exactly one metric, so there is nothing to
// select between. Kept as its own sibling component (not folded into
// TourismLegend's model) — see Map.client.vue's watch pair for why the two
// layers are exclusive on the map despite living in separate components.
const active = defineModel<boolean>('active', { required: true })
// Owned by Map.client.vue so it can keep this panel and the tourism-grid
// legend's panel mutually exclusive — see TourismLegend.vue's `open` model
// for why.
const open = defineModel<boolean>('open', { default: false })

defineProps<{
  breaks: number[]
}>()

const { t } = useI18n()

// This legend has exactly one metric — unlike the category picker next to
// it, there's nothing to choose once opened, so opening it is the same
// action as turning the layer on. Without this, opening the panel alone
// (its most obvious first click) left the layer off and the map unchanged.
function toggleOpen(): void {
  // Read once into a local before writing: `open` is a defineModel ref bound
  // to a parent computed (for panel-exclusivity), and re-reading `open.value`
  // immediately after assigning it can still observe the pre-update value
  // until the parent's computed round-trips — the local capture avoids
  // depending on that timing.
  const next = !open.value
  open.value = next
  if (next) active.value = true
}
</script>

<template>
  <div class="flex flex-col items-start gap-1">
    <button
      type="button"
      class="haex-dense cursor-pointer rounded-md border border-slate-900/15 bg-white/95 px-2.5 py-1 text-xs font-semibold text-gray-900 shadow-sm"
      :aria-expanded="open"
      aria-controls="tourism-visitor-legend-panel"
      @click="toggleOpen"
    >
      {{ t('map.tourismVisitorToggle') }}
    </button>
    <div
      v-if="open"
      id="tourism-visitor-legend-panel"
      class="w-56 rounded-md border border-slate-900/15 bg-white/95 px-2 py-1.5 text-xs leading-tight text-gray-900 shadow-sm backdrop-blur-sm"
    >
      <button
        type="button"
        class="haex-dense mb-1.5 w-full cursor-pointer rounded px-1 py-1 text-left hover:bg-slate-900/10"
        :class="{ 'bg-slate-900/10 font-semibold': active }"
        @click="active = !active"
      >
        {{ t('map.tourismVisitorUnit') }}
      </button>
      <AuctionTourismVisitorScale :breaks="breaks" />
      <button
        type="button"
        class="haex-dense mt-1 w-full cursor-pointer rounded border-t border-slate-900/10 px-1 pt-1.5 text-left text-gray-500 hover:bg-slate-900/10"
        @click="active = false"
      >
        {{ t('map.tourismLayerOff') }}
      </button>
      <p class="mt-1.5 border-t border-slate-900/10 pt-1.5 text-[9px] leading-snug text-gray-400">
        {{ t('map.tourismVisitorAttribution') }}
      </p>
    </div>
  </div>
</template>
