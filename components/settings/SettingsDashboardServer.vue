<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { formatBytes, formatMetric } from '~/lib/dashboard-format'
import { opsLevel, type OpsMetric } from '~/lib/ops-thresholds'
import { serverValues } from '~/lib/settings-problems'
import type { ServerFigures } from '~/server/utils/dashboard-server'

const { t, locale } = useI18n()
const { pending, error, run } = useSettingsAction()
const figures = ref<ServerFigures | null>(null)

const METRICS: OpsMetric[] = ['disk', 'memory', 'swap', 'load', 'restarts']

const tiles = computed(() => {
  const server = figures.value
  if (!server) return []
  const values = serverValues(server)
  const size = (part: { total: number; used: number } | null) => part
    ? t('settings.dashboard.of', { used: formatBytes(part.used, locale.value), total: formatBytes(part.total, locale.value) })
    : undefined
  const details: Partial<Record<OpsMetric, string>> = {
    disk: size(server.disk),
    memory: size(server.memory),
    swap: size(server.swap),
    load: server.load
      ? t('settings.dashboard.loadOf', { load: server.load.load15.toLocaleString(locale.value), cores: server.load.cores })
      : undefined,
  }
  return METRICS.map((metric) => {
    const value = values[metric]
    return {
      metric,
      value: value == null ? null : formatMetric(metric, value, locale.value),
      level: value == null ? null : opsLevel(metric, value),
      detail: details[metric],
    }
  })
})

/** Photos, raw archive, database and cache from the hourly sample; the rest of the disk
 *  used at that time is everything the app cannot see. */
const parts = computed(() => {
  const sample = figures.value?.sample
  if (!sample) return []
  const used = sample.diskUsed
  const known = (['photos', 'rawArchive', 'database', 'cache'] as const).map((key) => ({ key, bytes: sample.breakdown[key] }))
  // With the total or a part unmeasured the rest is unknown too.
  const rest = used == null || known.some((part) => part.bytes == null)
    ? null
    : Math.max(0, used - known.reduce((sum, part) => sum + part.bytes!, 0))
  return [...known, { key: 'other' as const, bytes: rest }]
    .map((part) => ({ ...part, share: used && part.bytes != null ? part.bytes / used : 0 }))
})

async function load(): Promise<void> {
  const result = await run(() => $fetch<ServerFigures>('/api/settings/dashboard/server', { cache: 'no-store' }), 'settings.dashboard.loadError')
  if (result) figures.value = result
}

onMounted(load)
</script>

<template>
  <section class="space-y-4">
    <h2 class="text-lg font-semibold">{{ $t('settings.dashboard.server') }}</h2>
    <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    <Loader2 v-if="pending && !figures" class="h-5 w-5 animate-spin text-muted-foreground" />
    <template v-if="figures">
      <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
        <SettingsMetricTile
          v-for="tile in tiles"
          :key="tile.metric"
          :label="$t(`settings.dashboard.metrics.${tile.metric}`)"
          :value="tile.value"
          :level="tile.level"
          :detail="tile.detail"
        />
      </div>

      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>{{ $t('settings.dashboard.breakdown') }}</ShadcnCardTitle>
          <p class="text-sm text-muted-foreground">
            {{ figures.sample
              ? $t('settings.dashboard.measured', { at: new Date(figures.sample.sampledAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) })
              : $t('settings.dashboard.notMeasured') }}
          </p>
        </ShadcnCardHeader>
        <ShadcnCardContent v-if="figures.sample" class="space-y-4">
          <dl class="space-y-2">
            <div v-for="part in parts" :key="part.key" class="grid grid-cols-[8rem_1fr_6rem] items-center gap-3 text-sm">
              <dt>{{ $t(`settings.dashboard.parts.${part.key}`) }}</dt>
              <dd class="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div class="h-full bg-primary" :style="{ width: `${Math.min(100, part.share * 100)}%` }" />
              </dd>
              <dd class="text-right tabular-nums">{{ part.bytes == null ? $t('settings.dashboard.unavailable') : formatBytes(part.bytes, locale) }}</dd>
            </div>
          </dl>
          <div v-if="figures.sample.breakdown.tables?.length !== 0" class="space-y-1">
            <h3 class="text-sm font-semibold">{{ $t('settings.dashboard.tables') }}</h3>
            <p v-if="!figures.sample.breakdown.tables" class="text-xs text-muted-foreground">{{ $t('settings.dashboard.unavailable') }}</p>
            <p v-for="table in figures.sample.breakdown.tables" :key="table.name" class="flex justify-between gap-3 text-xs text-muted-foreground">
              <span class="truncate">{{ table.name }}</span>
              <span class="tabular-nums">{{ formatBytes(table.bytes, locale) }}</span>
            </p>
          </div>
        </ShadcnCardContent>
      </ShadcnCard>

      <ShadcnCard>
        <ShadcnCardHeader>
          <ShadcnCardTitle>{{ $t('settings.dashboard.history') }}</ShadcnCardTitle>
          <p v-if="figures.daysUntilFull != null" class="text-sm text-muted-foreground">
            {{ $t('settings.dashboard.daysUntilFull', { count: figures.daysUntilFull.toLocaleString(locale) }, figures.daysUntilFull) }}
          </p>
        </ShadcnCardHeader>
        <ShadcnCardContent>
          <SettingsDiskChart v-if="figures.history.length > 1" :history="figures.history" />
          <p v-else class="text-sm text-muted-foreground">{{ $t('settings.dashboard.historyShort') }}</p>
        </ShadcnCardContent>
      </ShadcnCard>
    </template>
  </section>
</template>
