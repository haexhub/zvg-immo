<script setup lang="ts">
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js'
import { Chart } from 'vue-chartjs'
import type { LocationClimateNormals } from '~/types/auction'

ChartJS.register(BarController, LineController, BarElement, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend)

const props = defineProps<{
  normals: LocationClimateNormals
}>()

const { t } = useI18n()
const intlLocale = useIntlLocale()

const colors = useChartColors()

const monthLabels = computed(() => props.normals.months.map((m) =>
  new Date(Date.UTC(2000, m.month - 1, 1)).toLocaleDateString(intlLocale.value, { month: 'short', timeZone: 'UTC' })))

const chartData = computed<ChartData<'bar' | 'line'>>(() => ({
  labels: monthLabels.value,
  datasets: [
    {
      type: 'bar' as const,
      label: t('objektDetail.climatePrecipitation'),
      data: props.normals.months.map((m) => m.precipitationAvgMm),
      backgroundColor: colors.value.series[0],
      hoverBackgroundColor: colors.value.series[0],
      borderRadius: 4,
      maxBarThickness: 24,
      yAxisID: 'precip',
      order: 4,
    },
    {
      type: 'line' as const,
      label: t('objektDetail.climateTempMax'),
      data: props.normals.months.map((m) => m.tempMaxAvgC),
      borderColor: colors.value.series[1],
      backgroundColor: colors.value.series[1],
      pointHoverBackgroundColor: colors.value.series[1],
      borderWidth: 2,
      pointRadius: 4,
      pointBorderColor: colors.value.surface,
      pointBorderWidth: 2,
      tension: 0.3,
      yAxisID: 'temp',
      order: 1,
    },
    {
      type: 'line' as const,
      label: t('objektDetail.climateTempMean'),
      data: props.normals.months.map((m) => m.tempMeanAvgC),
      borderColor: colors.value.series[2],
      backgroundColor: colors.value.series[2],
      pointHoverBackgroundColor: colors.value.series[2],
      borderWidth: 2,
      pointRadius: 4,
      pointBorderColor: colors.value.surface,
      pointBorderWidth: 2,
      tension: 0.3,
      yAxisID: 'temp',
      order: 2,
    },
    {
      type: 'line' as const,
      label: t('objektDetail.climateTempMin'),
      data: props.normals.months.map((m) => m.tempMinAvgC),
      borderColor: colors.value.series[3],
      backgroundColor: colors.value.series[3],
      pointHoverBackgroundColor: colors.value.series[3],
      borderWidth: 2,
      pointRadius: 4,
      pointBorderColor: colors.value.surface,
      pointBorderWidth: 2,
      tension: 0.3,
      yAxisID: 'temp',
      order: 3,
    },
  ],
}))

const chartOptions = computed<ChartOptions<'bar' | 'line'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  locale: intlLocale.value,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: {
      position: 'bottom',
      labels: { color: colors.value.text, usePointStyle: true, boxHeight: 8, boxWidth: 8, padding: 16 },
    },
    tooltip: {
      backgroundColor: colors.value.surface,
      titleColor: colors.value.ink,
      bodyColor: colors.value.ink,
      borderColor: colors.value.grid,
      borderWidth: 1,
      padding: 10,
      callbacks: {
        label: (ctx) => `${ctx.dataset.label}: ${ctx.formattedValue}${ctx.dataset.yAxisID === 'precip' ? ' mm' : ' °C'}`,
      },
    },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { color: colors.value.text },
    },
    temp: {
      type: 'linear',
      position: 'left',
      grid: { color: colors.value.grid },
      ticks: { color: colors.value.text, callback: (v) => `${v}°C` },
    },
    precip: {
      type: 'linear',
      position: 'right',
      beginAtZero: true,
      grid: { display: false },
      ticks: { color: colors.value.text, callback: (v) => `${v} mm` },
    },
  },
}))

function formatTemp(n: number): string {
  return `${n.toLocaleString(intlLocale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`
}
function formatPrecip(n: number): string {
  return `${n.toLocaleString(intlLocale.value, { maximumFractionDigits: 0 })} mm`
}
</script>

<template>
  <div class="space-y-4">
    <div class="h-72 w-full">
      <Chart type="bar" :data="chartData" :options="chartOptions" />
    </div>
    <div class="overflow-x-auto">
      <ShadcnTable class="whitespace-nowrap">
        <ShadcnTableHeader>
          <ShadcnTableRow>
            <ShadcnTableHead class="whitespace-nowrap">{{ $t('objektDetail.climateMonth') }}</ShadcnTableHead>
            <ShadcnTableHead v-for="(label, i) in monthLabels" :key="i" class="text-right tabular-nums">{{ label }}</ShadcnTableHead>
          </ShadcnTableRow>
        </ShadcnTableHeader>
        <ShadcnTableBody>
          <ShadcnTableRow>
            <ShadcnTableCell class="whitespace-nowrap font-medium">{{ $t('objektDetail.climateTempMax') }}</ShadcnTableCell>
            <ShadcnTableCell v-for="m in normals.months" :key="m.month" class="text-right tabular-nums">{{ formatTemp(m.tempMaxAvgC) }}</ShadcnTableCell>
          </ShadcnTableRow>
          <ShadcnTableRow>
            <ShadcnTableCell class="whitespace-nowrap font-medium">{{ $t('objektDetail.climateTempMean') }}</ShadcnTableCell>
            <ShadcnTableCell v-for="m in normals.months" :key="m.month" class="text-right tabular-nums">{{ formatTemp(m.tempMeanAvgC) }}</ShadcnTableCell>
          </ShadcnTableRow>
          <ShadcnTableRow>
            <ShadcnTableCell class="whitespace-nowrap font-medium">{{ $t('objektDetail.climateTempMin') }}</ShadcnTableCell>
            <ShadcnTableCell v-for="m in normals.months" :key="m.month" class="text-right tabular-nums">{{ formatTemp(m.tempMinAvgC) }}</ShadcnTableCell>
          </ShadcnTableRow>
          <ShadcnTableRow>
            <ShadcnTableCell class="whitespace-nowrap font-medium">{{ $t('objektDetail.climatePrecipitation') }}</ShadcnTableCell>
            <ShadcnTableCell v-for="m in normals.months" :key="m.month" class="text-right tabular-nums">{{ formatPrecip(m.precipitationAvgMm) }}</ShadcnTableCell>
          </ShadcnTableRow>
        </ShadcnTableBody>
      </ShadcnTable>
    </div>
    <p class="text-xs text-muted-foreground">
      {{ $t('objektDetail.climateNormalsHint', { start: normals.periodStartYear, end: normals.periodEndYear }) }}
    </p>
  </div>
</template>
