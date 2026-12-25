<script setup lang="ts">
import { ChevronLeft, Loader2, Trash2 } from '@lucide/vue'
import type { ArchiveCountryRow } from '~/server/api/settings/archive/countries.get'
import type { ArchiveRegionRow } from '~/server/api/settings/archive/regions.get'
import type { ArchiveCaseRow } from '~/server/api/settings/archive/cases.get'
import type { ArchiveDocumentRow } from '~/server/utils/archive-documents'
import type { DeleteRawArchiveCountryResult } from '~/server/utils/raw-archive-delete'
import { useSettingsError } from '~/composables/settings/useSettingsError'

type Level = 'country' | 'region' | 'case' | 'document'

const { t } = useI18n()
const intlLocale = useIntlLocale()
const { normalizeSettingsError } = useSettingsError()

const level = ref<Level>('country')
const selectedCountry = ref<{ code: string; label: string } | null>(null)
const selectedRegion = ref<string | null>(null)
const selectedCase = ref<ArchiveCaseRow | null>(null)

const countries = ref<ArchiveCountryRow[]>([])
const regions = ref<ArchiveRegionRow[]>([])
const cases = ref<ArchiveCaseRow[]>([])
const documents = ref<ArchiveDocumentRow[]>([])

const pending = ref(false)
const error = ref<string | null>(null)
const deleteCountryPending = ref<string | null>(null)
const deleteCountryResult = ref<DeleteRawArchiveCountryResult | null>(null)

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(intlLocale.value)
}

// Drilldown clicks and goBack() don't wait for an in-flight load, so only the
// latest request may apply its result — a slower earlier response would
// otherwise show region A's cases under region B's breadcrumb, or jump back
// to the document list after the user already navigated away.
let loadRequestId = 0

async function withLoading<T>(fn: () => Promise<T>): Promise<T | undefined> {
  const requestId = ++loadRequestId
  pending.value = true
  error.value = null
  try {
    const result = await fn()
    return requestId === loadRequestId ? result : undefined
  } catch (err) {
    if (requestId === loadRequestId) error.value = normalizeSettingsError(err, t('settings.archive.loadError'))
    return undefined
  } finally {
    if (requestId === loadRequestId) pending.value = false
  }
}

const retry = ref<() => void>(() => loadCountries())

async function loadCountries(): Promise<void> {
  retry.value = () => loadCountries()
  const result = await withLoading(() => $fetch<ArchiveCountryRow[]>('/api/settings/archive/countries'))
  if (result) countries.value = result
}

async function openCountry(row: ArchiveCountryRow): Promise<void> {
  selectedCountry.value = { code: row.code, label: row.label }
  retry.value = () => openCountry(row)
  const result = await withLoading(() =>
    $fetch<ArchiveRegionRow[]>('/api/settings/archive/regions', { query: { country: row.code } }),
  )
  if (result) {
    regions.value = result
    level.value = 'region'
  }
}

async function deleteCountry(row: ArchiveCountryRow): Promise<void> {
  if (pending.value || deleteCountryPending.value) return
  const ok = await askConfirmation(t('settings.archive.deleteCountryConfirm', { country: row.label }))
  if (!ok) return

  deleteCountryPending.value = row.code
  deleteCountryResult.value = null
  error.value = null
  try {
    deleteCountryResult.value = await $fetch<DeleteRawArchiveCountryResult>(
      `/api/settings/archive/countries/${encodeURIComponent(row.code)}`,
      { method: 'DELETE' },
    )
    await loadCountries()
  } catch (err) {
    error.value = normalizeSettingsError(err, t('settings.archive.deleteCountryError'))
  } finally {
    deleteCountryPending.value = null
  }
}

async function openRegion(row: ArchiveRegionRow): Promise<void> {
  if (!selectedCountry.value) return
  selectedRegion.value = row.region
  retry.value = () => openRegion(row)
  const result = await withLoading(() =>
    $fetch<ArchiveCaseRow[]>('/api/settings/archive/cases', {
      query: { country: selectedCountry.value!.code, region: row.region },
    }),
  )
  if (result) {
    cases.value = result
    level.value = 'case'
  }
}

async function openCase(row: ArchiveCaseRow): Promise<void> {
  selectedCase.value = row
  retry.value = () => openCase(row)
  const result = await withLoading(() =>
    $fetch<ArchiveDocumentRow[]>('/api/settings/archive/documents', {
      query: { platform: row.platform, externalId: row.externalId },
    }),
  )
  if (result) {
    documents.value = result
    level.value = 'document'
  }
}

function goBack(): void {
  loadRequestId++
  pending.value = false
  error.value = null
  if (level.value === 'document') level.value = 'case'
  else if (level.value === 'case') level.value = 'region'
  else if (level.value === 'region') level.value = 'country'
}

onMounted(loadCountries)
</script>

<template>
  <div class="space-y-4">
    <p class="text-sm text-muted-foreground">
      {{ $t('settings.archive.description') }}
    </p>

    <div v-if="level !== 'country'" class="flex items-center gap-2 text-sm text-muted-foreground">
      <ShadcnButton type="button" variant="ghost" size="sm" @click="goBack">
        <ChevronLeft class="h-4 w-4" />
        {{ $t('settings.archive.back') }}
      </ShadcnButton>
      <span v-if="selectedCountry">{{ selectedCountry.label }}</span>
      <span v-if="selectedRegion && level !== 'region'">/ {{ selectedRegion }}</span>
      <span v-if="selectedCase && level === 'document'">/ {{ selectedCase.caseLabel }}</span>
    </div>

    <div v-if="error" class="flex items-center gap-2 text-sm text-destructive">
      <span role="alert">{{ error }}</span>
      <ShadcnButton type="button" variant="ghost" size="sm" @click="retry()">
        {{ $t('settings.archive.retry') }}
      </ShadcnButton>
    </div>
    <p v-if="deleteCountryResult" class="text-sm text-success">
      {{ $t('settings.archive.deleteCountryDone', {
        country: deleteCountryResult.country.toUpperCase(),
        captures: deleteCountryResult.deleted.captures,
        sets: deleteCountryResult.deleted.documentSets,
        blobs: deleteCountryResult.deleted.blobs,
      }) }}
    </p>
    <p v-if="pending" class="text-sm text-muted-foreground">{{ $t('settings.archive.loading') }}</p>

    <template v-if="level === 'country'">
      <ShadcnTable v-if="countries.length" class="whitespace-nowrap min-w-[520px]">
        <ShadcnTableHeader>
          <ShadcnTableRow>
            <ShadcnTableHead>{{ $t('settings.archive.colCountry') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colCount') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colLast') }}</ShadcnTableHead>
            <ShadcnTableHead class="text-right">{{ $t('settings.archive.colActions') }}</ShadcnTableHead>
          </ShadcnTableRow>
        </ShadcnTableHeader>
        <ShadcnTableBody>
          <ShadcnTableRow v-for="c in countries" :key="c.code">
            <ShadcnTableCell>{{ c.label }}</ShadcnTableCell>
            <ShadcnTableCell class="tabular-nums">{{ c.count }}</ShadcnTableCell>
            <ShadcnTableCell class="text-xs text-muted-foreground">{{ formatDate(c.lastCapturedAt) }}</ShadcnTableCell>
            <ShadcnTableCell class="text-right">
              <div class="flex justify-end gap-2">
                <ShadcnButton type="button" variant="outline" size="sm" :disabled="deleteCountryPending !== null" @click="openCountry(c)">
                  {{ $t('settings.archive.open') }}
                </ShadcnButton>
                <ShadcnButton
                  type="button"
                  variant="destructive"
                  size="icon-sm"
                  :title="$t('settings.archive.deleteCountry')"
                  :aria-label="$t('settings.archive.deleteCountry')"
                  :disabled="pending || deleteCountryPending !== null"
                  @click="deleteCountry(c)"
                >
                  <Loader2 v-if="deleteCountryPending === c.code" class="h-4 w-4 animate-spin" />
                  <Trash2 v-else class="h-4 w-4" />
                </ShadcnButton>
              </div>
            </ShadcnTableCell>
          </ShadcnTableRow>
        </ShadcnTableBody>
      </ShadcnTable>
      <p v-else class="text-sm text-muted-foreground">{{ $t('settings.archive.empty') }}</p>
    </template>

    <template v-else-if="level === 'region'">
      <ShadcnTable v-if="regions.length" class="whitespace-nowrap min-w-[520px]">
        <ShadcnTableHeader>
          <ShadcnTableRow>
            <ShadcnTableHead>{{ $t('settings.archive.colRegion') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colCount') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colLast') }}</ShadcnTableHead>
            <ShadcnTableHead class="text-right">{{ $t('settings.archive.colActions') }}</ShadcnTableHead>
          </ShadcnTableRow>
        </ShadcnTableHeader>
        <ShadcnTableBody>
          <ShadcnTableRow v-for="r in regions" :key="r.region">
            <ShadcnTableCell>{{ r.region }}</ShadcnTableCell>
            <ShadcnTableCell class="tabular-nums">{{ r.count }}</ShadcnTableCell>
            <ShadcnTableCell class="text-xs text-muted-foreground">{{ formatDate(r.lastCapturedAt) }}</ShadcnTableCell>
            <ShadcnTableCell class="text-right">
              <ShadcnButton type="button" variant="outline" size="sm" @click="openRegion(r)">
                {{ $t('settings.archive.open') }}
              </ShadcnButton>
            </ShadcnTableCell>
          </ShadcnTableRow>
        </ShadcnTableBody>
      </ShadcnTable>
      <p v-else class="text-sm text-muted-foreground">{{ $t('settings.archive.empty') }}</p>
    </template>

    <template v-else-if="level === 'case'">
      <ShadcnTable v-if="cases.length" class="whitespace-nowrap min-w-[640px]">
        <ShadcnTableHeader>
          <ShadcnTableRow>
            <ShadcnTableHead>{{ $t('settings.archive.colCase') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colAuthority') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colCount') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colLast') }}</ShadcnTableHead>
            <ShadcnTableHead class="text-right">{{ $t('settings.archive.colActions') }}</ShadcnTableHead>
          </ShadcnTableRow>
        </ShadcnTableHeader>
        <ShadcnTableBody>
          <ShadcnTableRow v-for="c in cases" :key="`${c.platform}:${c.externalId}`">
            <ShadcnTableCell>{{ c.caseLabel }}</ShadcnTableCell>
            <ShadcnTableCell class="text-xs text-muted-foreground">{{ c.authority ?? '–' }}</ShadcnTableCell>
            <ShadcnTableCell class="tabular-nums">{{ c.count }}</ShadcnTableCell>
            <ShadcnTableCell class="text-xs text-muted-foreground">{{ formatDate(c.lastCapturedAt) }}</ShadcnTableCell>
            <ShadcnTableCell class="text-right">
              <ShadcnButton type="button" variant="outline" size="sm" @click="openCase(c)">
                {{ $t('settings.archive.open') }}
              </ShadcnButton>
            </ShadcnTableCell>
          </ShadcnTableRow>
        </ShadcnTableBody>
      </ShadcnTable>
      <p v-else class="text-sm text-muted-foreground">{{ $t('settings.archive.empty') }}</p>
    </template>

    <template v-else-if="level === 'document'">
      <ShadcnTable v-if="documents.length" class="whitespace-nowrap min-w-[640px]">
        <ShadcnTableHeader>
          <ShadcnTableRow>
            <ShadcnTableHead>{{ $t('settings.archive.colVersion') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colKind') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colDocument') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colType') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colSize') }}</ShadcnTableHead>
            <ShadcnTableHead>{{ $t('settings.archive.colLast') }}</ShadcnTableHead>
            <ShadcnTableHead class="text-right">{{ $t('settings.archive.colActions') }}</ShadcnTableHead>
          </ShadcnTableRow>
        </ShadcnTableHeader>
        <ShadcnTableBody>
          <ShadcnTableRow v-for="d in documents" :key="d.id">
            <ShadcnTableCell class="tabular-nums">
              {{ d.setVersion ? `v${d.setVersion}` : '–' }}
            </ShadcnTableCell>
            <ShadcnTableCell>{{ $t(`settings.archive.kind.${d.kind}`) }}</ShadcnTableCell>
            <ShadcnTableCell class="max-w-[220px] truncate text-xs text-muted-foreground">
              {{ d.label || d.filename || d.sourceUrl || '–' }}
            </ShadcnTableCell>
            <ShadcnTableCell class="text-xs text-muted-foreground">{{ d.contentType }}</ShadcnTableCell>
            <ShadcnTableCell class="tabular-nums">{{ (d.byteSize / 1024).toFixed(0) }} KB</ShadcnTableCell>
            <ShadcnTableCell class="text-xs text-muted-foreground">{{ formatDate(d.capturedAt) }}</ShadcnTableCell>
            <ShadcnTableCell class="text-right">
              <a
                :href="`/api/settings/archive/download/${d.id}`"
                download
                target="_blank"
                class="inline-flex h-8 items-center rounded-md border px-3 text-sm hover:bg-hover"
              >
                {{ $t('settings.archive.download') }}
              </a>
            </ShadcnTableCell>
          </ShadcnTableRow>
        </ShadcnTableBody>
      </ShadcnTable>
      <p v-else class="text-sm text-muted-foreground">{{ $t('settings.archive.empty') }}</p>
    </template>
  </div>
</template>
