<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { useSettingsError } from '~/composables/settings/useSettingsError'
import { formatPercent } from '~/lib/dashboard-format'
import type { DashboardRange, ProcessingFigures } from '~/server/utils/dashboard-processing'

const RANGES: DashboardRange[] = ['24h', '7d', '30d']

const { t, locale } = useI18n()
const countryLabel = useCountryLabel()
const { normalizeSettingsError } = useSettingsError()
const pending = ref(false)
const error = ref<string | null>(null)
const range = ref<DashboardRange>('24h')
const figures = ref<ProcessingFigures | null>(null)

const number = (value: number | null | undefined) => value == null ? null : value.toLocaleString(locale.value)
const sum = (pick: (row: NonNullable<ProcessingFigures['models']>[number]) => number) =>
  figures.value?.models?.reduce((total, row) => total + pick(row), 0)
/** Sum of the calls that have a price; unknown when none of them has one. */
const cost = computed(() => {
  const models = figures.value?.models
  if (!models) return { value: null, partial: false }
  const priced = models.filter((row) => row.costUsd != null)
  const total = priced.reduce((sum, row) => sum + row.costUsd!, 0)
  return {
    value: models.length > 0 && priced.length === 0 ? null : total.toLocaleString(locale.value, { style: 'currency', currency: 'USD' }),
    partial: priced.length > 0 && models.some((row) => row.unpricedCalls > 0),
  }
})
const signed = (value: number) => value.toLocaleString(locale.value, { signDisplay: 'exceptZero' })

// Only the newest request may change what is shown.
let latest = 0

async function load(): Promise<void> {
  const request = ++latest
  pending.value = true
  error.value = null
  try {
    const result = await $fetch<ProcessingFigures>('/api/settings/dashboard/processing', { query: { range: range.value }, cache: 'no-store' })
    if (request === latest) figures.value = result
  } catch (err) {
    if (request === latest) error.value = normalizeSettingsError(err, t('settings.dashboard.loadError'))
  } finally {
    if (request === latest) pending.value = false
  }
}

function choose(next: DashboardRange): void {
  range.value = next
  figures.value = null
  void load()
}

onMounted(load)
</script>

<template>
  <section class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-lg font-semibold">{{ $t('settings.dashboard.processing') }}</h2>
      <div role="group" :aria-label="$t('settings.dashboard.range')" class="flex gap-2">
        <ShadcnButton v-for="option in RANGES" :key="option" type="button" size="sm" :variant="range === option ? 'default' : 'outline'" :aria-pressed="range === option" @click="choose(option)">
          {{ $t(`settings.dashboard.ranges.${option}`) }}
        </ShadcnButton>
      </div>
    </div>
    <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    <Loader2 v-if="pending && !figures" class="h-5 w-5 animate-spin text-muted-foreground" />
    <template v-if="figures">
      <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SettingsMetricTile :label="$t('settings.dashboard.details')" :value="number(figures.detailsFetched)" />
        <SettingsMetricTile :label="$t('settings.dashboard.calls')" :value="number(sum((row) => row.calls - row.failed))" />
        <SettingsMetricTile :label="$t('settings.dashboard.failed')" :value="number(sum((row) => row.failed))" />
        <SettingsMetricTile :label="$t('settings.dashboard.cost')" :value="cost.value" :detail="cost.partial ? $t('settings.dashboard.costPartial') : undefined" />
      </div>

      <ShadcnCard>
        <ShadcnCardHeader><ShadcnCardTitle>{{ $t('settings.dashboard.models') }}</ShadcnCardTitle></ShadcnCardHeader>
        <ShadcnCardContent class="overflow-x-auto">
          <p v-if="!figures.models" class="text-sm text-muted-foreground">{{ $t('settings.dashboard.unavailable') }}</p>
          <p v-else-if="figures.models.length === 0" class="text-sm text-muted-foreground">{{ $t('settings.dashboard.none') }}</p>
          <ShadcnTable v-else>
            <ShadcnTableHeader>
              <ShadcnTableRow>
                <ShadcnTableHead>{{ $t('settings.dashboard.model') }}</ShadcnTableHead>
                <ShadcnTableHead class="text-right">{{ $t('settings.dashboard.callCount') }}</ShadcnTableHead>
                <ShadcnTableHead class="text-right">{{ $t('settings.dashboard.rejection') }}</ShadcnTableHead>
              </ShadcnTableRow>
            </ShadcnTableHeader>
            <ShadcnTableBody>
              <ShadcnTableRow v-for="row in figures.models" :key="`${row.provider}/${row.model}`">
                <ShadcnTableCell>{{ row.provider }}/{{ row.model }}</ShadcnTableCell>
                <ShadcnTableCell class="text-right tabular-nums">{{ number(row.calls) }}</ShadcnTableCell>
                <ShadcnTableCell class="text-right tabular-nums">{{ formatPercent(row.failed / row.calls, locale) }}</ShadcnTableCell>
              </ShadcnTableRow>
            </ShadcnTableBody>
          </ShadcnTable>
        </ShadcnCardContent>
      </ShadcnCard>

      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>{{ $t('settings.dashboard.backlog') }}</ShadcnCardTitle>
        </ShadcnCardHeader>
        <ShadcnCardContent class="overflow-x-auto">
          <p v-if="!figures.backlog" class="text-sm text-muted-foreground">{{ $t('settings.dashboard.unavailable') }}</p>
          <p v-else-if="figures.backlog.length === 0" class="text-sm text-muted-foreground">{{ $t('settings.dashboard.none') }}</p>
          <ShadcnTable v-else>
            <ShadcnTableHeader>
              <ShadcnTableRow>
                <ShadcnTableHead>{{ $t('settings.dashboard.country') }}</ShadcnTableHead>
                <ShadcnTableHead>{{ $t('settings.dashboard.stage') }}</ShadcnTableHead>
                <ShadcnTableHead class="text-right">{{ $t('settings.dashboard.open') }}</ShadcnTableHead>
                <ShadcnTableHead class="text-right">{{ $t('settings.dashboard.change') }}</ShadcnTableHead>
                <ShadcnTableHead class="text-right">{{ $t('settings.dashboard.eta') }}</ShadcnTableHead>
              </ShadcnTableRow>
            </ShadcnTableHeader>
            <ShadcnTableBody>
              <ShadcnTableRow v-for="row in figures.backlog" :key="`${row.country}:${row.kind}`">
                <ShadcnTableCell>
                  <NuxtLink :to="{ path: `/settings/countries/${row.country}`, query: { stage: row.kind, status: 'open' } }" class="hover:underline">{{ countryLabel(row.country) }}</NuxtLink>
                </ShadcnTableCell>
                <ShadcnTableCell>{{ $t(`settings.stages.${row.kind}`) }}</ShadcnTableCell>
                <ShadcnTableCell class="text-right tabular-nums">{{ number(row.open) }}</ShadcnTableCell>
                <ShadcnTableCell class="text-right tabular-nums">{{ row.change == null ? '–' : signed(row.change) }}</ShadcnTableCell>
                <ShadcnTableCell class="text-right tabular-nums">{{ row.etaDays == null ? '–' : $t('settings.dashboard.etaDays', { count: number(row.etaDays) }, row.etaDays) }}</ShadcnTableCell>
              </ShadcnTableRow>
            </ShadcnTableBody>
          </ShadcnTable>
        </ShadcnCardContent>
      </ShadcnCard>

      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>{{ $t('settings.dashboard.errors') }}</ShadcnCardTitle>
          <p v-if="range === '30d'" class="text-sm text-muted-foreground">{{ $t('settings.dashboard.errorsRetention') }}</p>
        </ShadcnCardHeader>
        <ShadcnCardContent class="overflow-x-auto">
          <p v-if="!figures.errors" class="text-sm text-muted-foreground">{{ $t('settings.dashboard.unavailable') }}</p>
          <p v-else-if="figures.errors.length === 0" class="text-sm text-muted-foreground">{{ $t('settings.dashboard.none') }}</p>
          <ShadcnTable v-else>
            <ShadcnTableHeader>
              <ShadcnTableRow>
                <ShadcnTableHead>{{ $t('settings.dashboard.task') }}</ShadcnTableHead>
                <ShadcnTableHead>{{ $t('settings.dashboard.category') }}</ShadcnTableHead>
                <ShadcnTableHead class="text-right">{{ $t('settings.dashboard.count') }}</ShadcnTableHead>
              </ShadcnTableRow>
            </ShadcnTableHeader>
            <ShadcnTableBody>
              <ShadcnTableRow v-for="row in figures.errors" :key="`${row.task}:${row.category}`">
                <ShadcnTableCell>{{ row.task }}</ShadcnTableCell>
                <ShadcnTableCell>{{ row.category }}</ShadcnTableCell>
                <ShadcnTableCell class="text-right tabular-nums">{{ number(row.count) }}</ShadcnTableCell>
              </ShadcnTableRow>
            </ShadcnTableBody>
          </ShadcnTable>
        </ShadcnCardContent>
      </ShadcnCard>
    </template>
  </section>
</template>
