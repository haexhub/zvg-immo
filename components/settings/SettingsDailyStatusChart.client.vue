<script setup lang="ts">
import {
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js'
import { Chart } from 'vue-chartjs'
import type { DailyStatusSnapshot } from '~/composables/settings/useSettingsStatusOverview'

type ChartStatus = 'all' | 'done' | 'pending' | 'open' | 'error'

const props = defineProps<{
  rows: DailyStatusSnapshot[]
  status: ChartStatus
}>()

const { locale, t } = useI18n()
ChartJS.register(CategoryScale, LineController, LineElement, LinearScale, PointElement, Tooltip, Legend)

const colors = useChartColors()
// Same token per state as SettingsStatusBar; its half-transparent "open" stays solid here so the line is visible.
const series = ['done', 'pending', 'open', 'error'] as const

const visibleSeries = computed(() => props.status === 'all'
  ? series
  : series.filter((key) => key === props.status))

function formatDay(day: string): string {
  return new Intl.DateTimeFormat(locale.value, { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
}

const chartData = computed(() => ({
  labels: props.rows.map((row) => formatDay(row.snapshotDate)),
  datasets: visibleSeries.value.map((key) => ({
    label: t(`settings.buckets.${key}`),
    data: props.rows.map((row) => row[key]),
    borderColor: colors.value[key],
    backgroundColor: colors.value[key],
    pointHoverBackgroundColor: colors.value[key],
    borderWidth: 2,
    pointRadius: 3,
    pointHoverRadius: 5,
    tension: 0.25,
  })),
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  locale: locale.value,
  plugins: {
    legend: { display: props.status === 'all', position: 'bottom' as const, labels: { color: colors.value.text, usePointStyle: true, boxWidth: 8 } },
    tooltip: {
      backgroundColor: colors.value.surface, titleColor: colors.value.ink, bodyColor: colors.value.ink,
      borderColor: colors.value.grid, borderWidth: 1, padding: 10,
      callbacks: { label: (ctx: { dataset: { label?: string }; parsed: { y: number | null } }) => `${ctx.dataset.label}: ${(ctx.parsed.y ?? 0).toLocaleString(locale.value)}` },
    },
  },
  scales: {
    x: { grid: { display: false }, ticks: { color: colors.value.text, maxRotation: 0 } },
    y: { beginAtZero: true, grid: { color: colors.value.grid }, ticks: { color: colors.value.text, precision: 0 } },
  },
}))
</script>

<template>
  <div class="h-64 w-full">
    <Chart type="line" :data="chartData" :options="chartOptions" />
  </div>
</template>
