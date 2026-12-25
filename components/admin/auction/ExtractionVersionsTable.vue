<script setup lang="ts">
import type { AuctionExtractionRunRow } from '~/server/utils/auction-technical'
import { formatCost } from '~/lib/auction-technical-helpers'

// A live Testlauf gets a synthetic 'pending' row (see [id].vue) that never
// reaches the server — the server-side type only knows 'success'/'failed'.
export type DisplayRunRow = Omit<AuctionExtractionRunRow, 'status'> & { status: AuctionExtractionRunRow['status'] | 'pending' }

const props = defineProps<{
  rows: DisplayRunRow[]
  selectedVersions: Set<number>
  promotePending: number | null
  formatDate: (value: string | null) => string
}>()
const emit = defineEmits<{
  'toggle-version': [version: number]
  promote: [version: number]
}>()

const { locale } = useI18n()
const formatTokens = (input: number | null, output: number | null): string =>
  input == null && output == null ? '—' : `${input ?? '—'} / ${output ?? '—'}`
</script>

<template>
  <ShadcnTable v-if="props.rows.length" class="whitespace-nowrap">
    <ShadcnTableHeader>
      <ShadcnTableRow>
        <ShadcnTableHead />
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.version') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.status') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.provider') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.runTrigger') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.duration') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.tokens') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.cost') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.confidence') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.createdAt') }}</ShadcnTableHead>
        <ShadcnTableHead>{{ $t('settings.auctionTechnical.fields.error') }}</ShadcnTableHead>
        <ShadcnTableHead />
      </ShadcnTableRow>
    </ShadcnTableHeader>
    <ShadcnTableBody>
      <ShadcnTableRow v-for="row in props.rows" :key="row.id">
        <ShadcnTableCell>
          <ShadcnCheckbox
            v-if="row.version != null"
            :model-value="props.selectedVersions.has(row.version)"
            :aria-label="`${$t('settings.auctionTechnical.fields.version')}: ${row.version}`"
            @update:model-value="() => emit('toggle-version', row.version!)"
          />
        </ShadcnTableCell>
        <ShadcnTableCell>{{ row.version ?? '—' }}</ShadcnTableCell>
        <ShadcnTableCell class="space-x-1">
          <ShadcnBadge v-if="row.status === 'pending'" variant="secondary">{{ $t('settings.auctionTechnical.badges.pending') }}</ShadcnBadge>
          <ShadcnBadge v-if="row.status === 'failed'" variant="destructive">{{ $t('settings.auctionTechnical.badges.failed') }}</ShadcnBadge>
          <!-- "Live" already implies a successful run; every other successful
               row would otherwise show an empty cell next to explicit "Fehlgeschlagen". -->
          <ShadcnBadge v-if="row.status === 'success' && !row.isLatest" variant="outline">{{ $t('settings.auctionTechnical.badges.success') }}</ShadcnBadge>
          <ShadcnBadge v-if="row.isLatest" variant="default">{{ $t('settings.auctionTechnical.badges.live') }}</ShadcnBadge>
          <ShadcnBadge v-if="row.isTrial" variant="secondary">{{ $t('settings.auctionTechnical.badges.trial') }}</ShadcnBadge>
        </ShadcnTableCell>
        <ShadcnTableCell>{{ row.llmProvider ? `${row.llmProvider}/${row.llmModel}` : (row.extractionSource ?? '—') }}</ShadcnTableCell>
        <ShadcnTableCell>{{ row.runTrigger ?? '—' }}</ShadcnTableCell>
        <ShadcnTableCell>{{ row.llmDurationMs != null ? `${row.llmDurationMs} ms` : '—' }}</ShadcnTableCell>
        <ShadcnTableCell>{{ formatTokens(row.llmInputTokens, row.llmOutputTokens) }}</ShadcnTableCell>
        <ShadcnTableCell>{{ formatCost(row.llmCostUsd, locale) }}</ShadcnTableCell>
        <ShadcnTableCell>{{ row.extractionConfidence ?? '—' }}</ShadcnTableCell>
        <ShadcnTableCell>{{ props.formatDate(row.createdAt) }}</ShadcnTableCell>
        <ShadcnTableCell class="max-w-md text-destructive">{{ row.errorMessage ?? '—' }}</ShadcnTableCell>
        <ShadcnTableCell>
          <ShadcnButton
            v-if="row.version != null && !row.isLatest"
            type="button" size="sm" variant="outline"
            :disabled="props.promotePending === row.version"
            @click="emit('promote', row.version!)"
          >
            {{ $t('settings.auctionTechnical.versions.promote') }}
          </ShadcnButton>
        </ShadcnTableCell>
      </ShadcnTableRow>
    </ShadcnTableBody>
  </ShadcnTable>
  <p v-else class="text-sm text-muted-foreground">{{ $t('settings.auctionTechnical.noData') }}</p>
</template>
