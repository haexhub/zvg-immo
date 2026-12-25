<script setup lang="ts">
// Daily LLM spend trend for the /settings cost card. Single series (cost per
// day) — no legend needed, the card title already names it (dataviz-skill:
// a lone series skips the legend box). .client.vue like the other two chart
// components in this app (SettingsDailyStatusChart, ClimateNormalsChart) so
// Chart.js's canvas never has to survive SSR/hydration.
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  LinearScale,
  Tooltip,
} from 'chart.js'
import { Chart } from 'vue-chartjs'
import type { LlmCostDailyRow } from '~/server/utils/llm-usage'

ChartJS.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip)

const props = defineProps<{
  daily: LlmCostDailyRow[]
}>()

const intlLocale = useIntlLocale()

const colors = useChartColors()

function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(intlLocale.value, { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
}
function formatCost(value: number | null): string {
  if (value == null) return '—'
  return value.toLocaleString(intlLocale.value, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 })
}

const chartData = computed(() => ({
  labels: props.daily.map((d) => formatDay(d.day)),
  datasets: [{
    data: props.daily.map((d) => d.costUsd),
    backgroundColor: colors.value.series[0],
    hoverBackgroundColor: colors.value.series[0],
    borderRadius: 4,
    maxBarThickness: 24,
  }],
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  locale: intlLocale.value,
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: colors.value.surface,
      titleColor: colors.value.ink,
      bodyColor: colors.value.ink,
      borderColor: colors.value.grid,
      borderWidth: 1,
      padding: 10,
      callbacks: {
        label: (ctx: { parsed: { y: number | null } }) => formatCost(ctx.parsed.y),
      },
    },
  },
  scales: {
    x: { grid: { display: false }, ticks: { color: colors.value.text } },
    y: {
      beginAtZero: true,
      grid: { color: colors.value.grid },
      ticks: { color: colors.value.text, callback: (v: string | number) => formatCost(Number(v)) },
    },
  },
}))
</script>

<template>
  <div class="h-48 w-full">
    <Chart type="bar" :data="chartData" :options="chartOptions" />
  </div>
</template>
