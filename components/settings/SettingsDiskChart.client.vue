<script setup lang="ts">
import { CategoryScale, Chart as ChartJS, LineController, LineElement, LinearScale, PointElement, Tooltip } from 'chart.js'
import { Chart } from 'vue-chartjs'
import { formatBytes } from '~/lib/dashboard-format'

const props = defineProps<{ history: { day: string; used: number }[] }>()

const { locale, t } = useI18n()
ChartJS.register(CategoryScale, LineController, LineElement, LinearScale, PointElement, Tooltip)

const colors = useChartColors()
const gigabyte = 1024 ** 3

const chartData = computed(() => ({
  labels: props.history.map((point) => new Intl.DateTimeFormat(locale.value, { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${point.day}T12:00:00Z`))),
  datasets: [{
    label: t('settings.dashboard.history'),
    data: props.history.map((point) => point.used / gigabyte),
    borderColor: colors.value.series[0],
    backgroundColor: colors.value.series[0],
    borderWidth: 2,
    pointRadius: 2,
    pointHoverRadius: 5,
  }],
}))
const options = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  interaction: { mode: 'index' as const, intersect: false },
  plugins: {
    tooltip: {
      backgroundColor: colors.value.surface,
      titleColor: colors.value.ink,
      bodyColor: colors.value.ink,
      callbacks: { label: (item: { parsed: { y: number | null } }) => formatBytes((item.parsed.y ?? 0) * gigabyte, locale.value) },
    },
  },
  scales: {
    x: { grid: { color: colors.value.grid }, ticks: { color: colors.value.text } },
    y: { grid: { color: colors.value.grid }, ticks: { color: colors.value.text, callback: (value: string | number) => `${value} GB` } },
  },
}))
</script>

<template>
  <div class="h-56">
    <Chart type="line" :data="chartData" :options="options" />
  </div>
</template>
