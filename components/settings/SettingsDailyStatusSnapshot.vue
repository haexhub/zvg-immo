<script setup lang="ts">
import type { DailyStatusSnapshot } from '~/composables/settings/useSettingsStatusOverview'
import { STATUS_BUCKETS, type StatusStage } from '~/lib/settings-status'

/** History of one processing step of one country. */
const props = defineProps<{
  country: string
  stage: StatusStage
  lang?: string
  snapshots: DailyStatusSnapshot[]
}>()

const { locale } = useI18n()
type ChartStatus = 'all' | 'done' | 'pending' | 'open' | 'error'

const chartPeriod = ref('14')
const chartStatus = ref<ChartStatus>('all')

const rows = computed(() => props.snapshots
  .filter((row) => row.country === props.country && row.kind === props.stage && (!props.lang || row.targetLang === props.lang))
  .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate)))
const latest = computed(() => rows.value.at(-1) ?? null)
const previous = computed(() => rows.value.at(-2) ?? null)
const chartRows = computed(() => rows.value.slice(-Number(chartPeriod.value)))

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat(locale.value, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${value}T12:00:00Z`))
}

function delta(value: number, before: number): string {
  const diff = value - before
  return diff === 0 ? '0' : `${diff > 0 ? '+' : ''}${diff.toLocaleString(locale.value)}`
}

function deltaClass(value: number, before: number, lowerIsBetter: boolean): string {
  if (value === before) return 'text-muted-foreground'
  const improvement = lowerIsBetter ? value < before : value > before
  return improvement ? 'text-success' : 'text-destructive'
}
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.dailySnapshots.title') }}</ShadcnCardTitle>
      <p class="text-sm text-muted-foreground">
        <template v-if="latest && previous">{{ $t('settings.dailySnapshots.description', { latest: dateLabel(latest.snapshotDate), previous: dateLabel(previous.snapshotDate) }) }}</template>
        <template v-else-if="latest">{{ $t('settings.dailySnapshots.first', { latest: dateLabel(latest.snapshotDate) }) }}</template>
        <template v-else>{{ $t('settings.dailySnapshots.empty') }}</template>
      </p>
    </ShadcnCardHeader>
    <ShadcnCardContent v-if="latest" class="space-y-4">
      <dl class="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div v-for="bucket in STATUS_BUCKETS" :key="bucket" class="rounded-md border p-3">
          <dt class="text-xs text-muted-foreground">{{ $t(`settings.buckets.${bucket}`) }}</dt>
          <dd class="font-semibold tabular-nums">
            {{ latest[bucket].toLocaleString(locale) }}
            <span v-if="previous" class="text-sm font-normal" :class="deltaClass(latest[bucket], previous[bucket], bucket !== 'done')">({{ delta(latest[bucket], previous[bucket]) }})</span>
          </dd>
        </div>
      </dl>
      <div class="flex flex-wrap gap-2">
        <ShadcnSelect v-model="chartStatus">
          <ShadcnSelectTrigger class="w-44" :aria-label="$t('settings.dailySnapshots.statusLabel')"><ShadcnSelectValue /></ShadcnSelectTrigger>
          <ShadcnSelectContent>
            <ShadcnSelectItem value="all">{{ $t('settings.dailySnapshots.allStatuses') }}</ShadcnSelectItem>
            <ShadcnSelectItem v-for="bucket in STATUS_BUCKETS" :key="bucket" :value="bucket">{{ $t(`settings.buckets.${bucket}`) }}</ShadcnSelectItem>
          </ShadcnSelectContent>
        </ShadcnSelect>
        <ShadcnSelect v-model="chartPeriod">
          <ShadcnSelectTrigger class="w-32" :aria-label="$t('settings.dailySnapshots.periodLabel')"><ShadcnSelectValue /></ShadcnSelectTrigger>
          <ShadcnSelectContent>
            <ShadcnSelectItem v-for="count in ['7', '14', '30', '90']" :key="count" :value="count">{{ $t('settings.dailySnapshots.days', { count }) }}</ShadcnSelectItem>
          </ShadcnSelectContent>
        </ShadcnSelect>
      </div>
      <SettingsDailyStatusChart :rows="chartRows" :status="chartStatus" />
    </ShadcnCardContent>
  </ShadcnCard>
</template>
