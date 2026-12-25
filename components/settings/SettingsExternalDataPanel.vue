<script setup lang="ts">
import { Loader2, Play } from '@lucide/vue'
import { useEditForm } from '~/composables/settings/useEditForm'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useSettingsError } from '~/composables/settings/useSettingsError'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { coveragePercent, CSV_IMPORT_SOURCE, SOURCE_IMPORT_RUNS, type ExternalDataCoverage, type ExternalDataSource } from '~/lib/external-data-sources'
import { SETTINGS_RUNS } from '~/lib/settings-runs'

const props = defineProps<{ coverage: ExternalDataCoverage[] }>()
const emit = defineEmits<{ saved: [] }>()

const { t } = useI18n()
const countryLabel = useCountryLabel()
const { formatBatchDate, loadLlmBatchJobs, startProgressPolling, isRunBusy } = useSettingsTaskOverview()
const { normalizeSettingsError } = useSettingsError()
const { pending, error, run } = useSettingsAction()

const source = ref<ExternalDataSource | null>(null)
const csvPath = ref('')
// Per source: an import may outlast the panel, and its outcome has to be there
// when that source is opened again.
const imports = reactive<Record<string, { pending: boolean; result: string | null; error: string | null }>>({})
const { open, form, dirty, edit: openForm } = useEditForm<Record<string, string>>(() => ({}))

const sourceCoverage = computed(() => props.coverage.find((entry) => entry.id === source.value?.id) ?? null)
const importRun = computed(() => {
  const key = SOURCE_IMPORT_RUNS[source.value?.id ?? '']
  return SETTINGS_RUNS.find((item) => item.key === key) ?? null
})
const needsCsv = computed(() => source.value?.id === CSV_IMPORT_SOURCE)
const currentImport = computed(() => imports[source.value?.id ?? ''] ?? null)
const importBusy = computed(() => currentImport.value?.pending || (importRun.value !== null && isRunBusy(importRun.value.key)))

function edit(value: ExternalDataSource): void {
  source.value = value
  csvPath.value = ''
  error.value = null
  openForm(Object.fromEntries(value.fields.map((field) => [field.key, field.storedValue != null ? String(field.storedValue) : ''])))
}

async function save(): Promise<void> {
  const id = source.value!.id
  const result = await run(() => $fetch(`/api/settings/external-data/sources/${id}`, { method: 'PUT', body: form.value }), 'settings.externalData.saveError')
  if (result === undefined) return
  open.value = false
  emit('saved')
}

async function runImport(background: typeof importRun.value, path: string): Promise<string> {
  if (background && 'start' in background) {
    await $fetch(background.start, { method: 'POST', body: {} })
    startProgressPolling(background.key)
    await loadLlmBatchJobs()
    return t('settings.externalData.cacheImport.started')
  }
  const summary = await $fetch<{ normalized?: number; generatedAt?: string }>('/api/settings/external-data/fr-dvf-cache', { method: 'POST', body: { csvPath: path } })
  // A skipped import answers without a number of records.
  if (typeof summary.normalized !== 'number') throw new Error(t('settings.externalData.cacheImport.skipped'))
  return t('settings.externalData.cacheImport.done', { normalized: summary.normalized, at: formatBatchDate(summary.generatedAt ?? null) })
}

async function startImport(): Promise<void> {
  const id = source.value!.id
  const path = csvPath.value.trim()
  if (needsCsv.value && !path) {
    imports[id] = { pending: false, result: null, error: t('settings.externalData.cacheImport.csvPathRequired') }
    return
  }
  imports[id] = { pending: true, result: null, error: null }
  try {
    imports[id] = { pending: false, result: await runImport(importRun.value, path), error: null }
  } catch (err) {
    imports[id] = { pending: false, result: null, error: normalizeSettingsError(err, t('settings.externalData.cacheImport.error')) }
  }
}

defineExpose({ edit })
</script>

<template>
  <SettingsEditPanel
    v-model:open="open"
    :title="source?.label ?? ''"
    :description="source?.licenseNote"
    :dirty="dirty"
    :pending="pending"
    :error="error"
    @submit="save"
  >
    <template v-if="source">
      <a :href="source.sourceUrl" target="_blank" rel="noopener" class="block break-all text-xs underline underline-offset-2 hover:text-foreground">{{ source.sourceUrl }}</a>
      <p class="text-xs text-muted-foreground">{{ $t('settings.externalData.fieldHint') }}</p>
      <div v-for="field in source.fields" :key="field.key" class="space-y-1">
        <ShadcnLabel :for="`source-${field.key}`" class="break-all">{{ field.envVar }}</ShadcnLabel>
        <ShadcnInput :id="`source-${field.key}`" v-model="form[field.key]" :type="field.type === 'number' ? 'number' : 'text'" step="any" :placeholder="String(field.effectiveValue)" />
      </div>
    </template>

    <template #extra>
      <section v-if="importRun || needsCsv" class="space-y-2 border-t pt-4">
        <h3 class="text-sm font-semibold">{{ $t('settings.externalData.cacheImport.title') }}</h3>
        <p class="text-xs text-muted-foreground">{{ $t('settings.externalData.cacheImport.description') }}</p>
        <div v-if="needsCsv" class="space-y-1">
          <ShadcnLabel for="source-csv-path">{{ $t('settings.externalData.cacheImport.csvPathLabel') }}</ShadcnLabel>
          <ShadcnInput id="source-csv-path" v-model="csvPath" />
        </div>
        <ShadcnButton type="button" size="sm" variant="outline" :disabled="importBusy || dirty" @click="startImport">
          <Loader2 v-if="importBusy" class="h-4 w-4 animate-spin" />
          <Play v-else class="h-4 w-4" />
          {{ importBusy ? $t('settings.externalData.cacheImport.importing') : $t('settings.externalData.cacheImport.import') }}
        </ShadcnButton>
        <p v-if="dirty" class="text-xs text-muted-foreground">{{ $t('settings.externalData.cacheImport.saveFirst') }}</p>
        <p v-if="currentImport?.result" role="status" class="text-xs text-success">{{ currentImport.result }}</p>
        <p v-if="currentImport?.error" role="alert" class="text-xs text-destructive">{{ currentImport.error }}</p>
      </section>

      <section v-if="sourceCoverage" class="space-y-3 border-t pt-4">
        <h3 class="text-sm font-semibold">{{ $t('settings.externalData.coverage.title') }}</h3>
        <p class="text-xs text-muted-foreground">
          {{ $t('settings.externalData.coverage.summary', { covered: sourceCoverage.covered, total: sourceCoverage.total, percent: coveragePercent(sourceCoverage) }) }}
        </p>
        <p v-if="sourceCoverage.byCountry.length === 0" class="text-xs text-muted-foreground">{{ $t('settings.externalData.coverage.empty') }}</p>
        <ul v-else class="space-y-2">
          <li v-for="row in sourceCoverage.byCountry" :key="row.country" class="space-y-1">
            <div class="flex items-baseline justify-between gap-2 text-xs">
              <span>{{ countryLabel(row.country) }}</span>
              <span class="tabular-nums text-muted-foreground">{{ row.covered }}/{{ row.total }}</span>
            </div>
            <ShadcnProgress :model-value="coveragePercent(row)" class="h-1.5" :aria-label="countryLabel(row.country)" />
          </li>
        </ul>
      </section>
    </template>
  </SettingsEditPanel>
</template>
