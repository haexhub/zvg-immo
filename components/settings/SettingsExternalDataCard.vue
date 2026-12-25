<script setup lang="ts">
import { Pencil } from '@lucide/vue'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { coveragePercent, type ExternalDataCoverage, type ExternalDataSource } from '~/lib/external-data-sources'

const { t, te } = useI18n()
const { formatBatchDate } = useSettingsTaskOverview()
const { error: sourcesError, run: runSources } = useSettingsAction()
const { error: coverageError, run: runCoverage } = useSettingsAction()

const sources = ref<ExternalDataSource[]>([])
const coverage = ref<ExternalDataCoverage[]>([])
const message = ref<string | null>(null)
const panel = ref<{ edit: (source: ExternalDataSource) => void } | null>(null)

const rows = computed(() => sources.value.map((source) => {
  const hint = `settings.externalData.usageHints.${source.id}`
  return { source, hint: te(hint) ? t(hint) : null, coverage: coverage.value.find((entry) => entry.id === source.id) ?? null }
}))

async function loadSources(): Promise<void> {
  const result = await runSources(() => $fetch<{ sources: ExternalDataSource[] }>('/api/settings/external-data/sources'), 'settings.externalData.loadError')
  if (result) sources.value = result.sources
}

async function loadCoverage(): Promise<void> {
  const result = await runCoverage(() => $fetch<{ sources: ExternalDataCoverage[] }>('/api/settings/external-data/coverage'), 'settings.externalData.coverage.loadError')
  if (result) coverage.value = result.sources
}

function edit(source: ExternalDataSource): void {
  message.value = null
  panel.value?.edit(source)
}

function onSaved(): void {
  message.value = t('settings.editPanel.saved')
  void loadSources()
}

onMounted(() => Promise.all([loadSources(), loadCoverage()]))
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.externalData.title') }}</ShadcnCardTitle>
      <ShadcnCardAction class="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-2 max-sm:justify-self-start">
        <ShadcnButton as-child variant="outline" size="sm">
          <NuxtLink to="/settings/runs">{{ $t('settings.externalData.toRuns') }}</NuxtLink>
        </ShadcnButton>
      </ShadcnCardAction>
    </ShadcnCardHeader>
    <ShadcnCardContent class="space-y-4">
      <p class="text-sm text-muted-foreground">{{ $t('settings.externalData.description') }}</p>
      <p v-if="sourcesError" role="alert" class="text-sm text-destructive">{{ sourcesError }}</p>
      <p v-if="coverageError" role="alert" class="text-sm text-destructive">{{ coverageError }}</p>
      <p v-if="message" role="status" class="text-sm text-success">{{ message }}</p>

      <ul v-if="rows.length > 0" class="divide-y rounded-lg border">
        <li v-for="{ source, hint, coverage: covered } in rows" :key="source.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
          <div class="min-w-0 flex-1 basis-56">
            <p class="break-words text-sm font-medium">{{ source.label }}</p>
            <p v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</p>
          </div>
          <div v-if="covered" class="min-w-0 flex-1 basis-40 space-y-1 text-xs text-muted-foreground">
            <ShadcnProgress :model-value="coveragePercent(covered)" class="h-1.5" :aria-label="$t('settings.externalData.coverage.title')" />
            <p>{{ $t('settings.externalData.coverage.short', { percent: coveragePercent(covered) }) }}</p>
            <p v-if="covered.lastSuccessAt">{{ $t('settings.externalData.coverage.lastSuccessAt', { at: formatBatchDate(covered.lastSuccessAt) }) }}</p>
          </div>
          <ShadcnBadge variant="outline" :class="source.isConfigured ? 'text-success border-success/40' : 'text-muted-foreground'">
            {{ source.isConfigured ? $t('settings.externalData.configured') : $t('settings.externalData.notConfigured') }}
          </ShadcnBadge>
          <ShadcnButton type="button" variant="outline" size="sm" :aria-label="$t('settings.editPanel.editNamed', { name: source.label })" @click="edit(source)">
            <Pencil class="h-4 w-4" /> {{ $t('settings.editPanel.edit') }}
          </ShadcnButton>
        </li>
      </ul>

      <SettingsExternalDataPanel ref="panel" :coverage="coverage" @saved="onSaved" />
    </ShadcnCardContent>
  </ShadcnCard>
</template>
