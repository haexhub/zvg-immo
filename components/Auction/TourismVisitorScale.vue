<script setup lang="ts">
import { TOURISM_NUTS_BIN_COLORS, TOURISM_NUTS_NO_DATA_COLOR } from '~/lib/tourism-nuts-categories'

// The colour scale of the visitor-density layer, shared by the search map's
// legend (TourismVisitorLegend) and the detail map's layer panel.
const props = defineProps<{
  breaks: number[]
}>()

const { t } = useI18n()
const intlLocale = useIntlLocale()

function formatValue(n: number): string {
  return n.toLocaleString(intlLocale.value, { maximumFractionDigits: 0 })
}

// One swatch per bin color, labelled with the half-open range it covers —
// the "scale legend" the dataviz skill calls for on a continuous/binned
// numeric layer, as opposed to a category picker.
const bins = computed(() => TOURISM_NUTS_BIN_COLORS.map((color, index) => {
  const lower = index > 0 ? props.breaks[index - 1] : undefined
  const upper = index < props.breaks.length ? props.breaks[index] : undefined
  const label = lower != null && upper != null
    ? `${formatValue(lower)}–${formatValue(upper)}`
    : upper != null
      ? `< ${formatValue(upper)}`
      : lower != null
        ? `> ${formatValue(lower)}`
        : ''
  return { color, label }
}))
</script>

<template>
  <div>
    <div class="flex gap-0.5">
      <div v-for="(bin, index) in bins" :key="index" class="flex-1 text-center">
        <span class="block h-3 w-full rounded-sm" :style="{ backgroundColor: bin.color }" />
        <span class="mt-0.5 block truncate text-[9px] opacity-70">{{ bin.label }}</span>
      </div>
    </div>
    <div class="mt-1.5 flex items-center gap-1.5">
      <span class="h-3 w-3 shrink-0 rounded-sm" :style="{ backgroundColor: TOURISM_NUTS_NO_DATA_COLOR }" />
      <span class="opacity-70">{{ t('map.tourismVisitorNoData') }}</span>
    </div>
  </div>
</template>
