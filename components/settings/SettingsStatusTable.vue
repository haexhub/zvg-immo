<script setup lang="ts">
// Auctions of one country in one step and state. The parent remounts it (key)
// when that selection changes, so sorting, filter and page always start over.
import { ArrowDown, ArrowUp, ArrowUpDown, Loader2, RefreshCw, Search } from '@lucide/vue'
import type { AuctionActivity } from '~/server/utils/auction-activity'
import { useAuctionActivity } from '~/composables/settings/useAuctionActivity'
import { useSettingsError } from '~/composables/settings/useSettingsError'
import type { StatusBucket, StatusList, StatusListItem } from '~/composables/settings/useSettingsStatusOverview'
import type { StageSelection } from '~/lib/settings-status'

type TableSort = 'platform' | 'title' | 'region' | 'error' | 'errorAt' | 'startedAt' | 'failures' | 'progress'

const PAGE_SIZE = 25

const props = defineProps<{
  country: string
  selection: StageSelection & { bucket: StatusBucket }
  actionPending: string | null
  /** Actions are only offered for active countries. */
  retryable: boolean
  itemKey: (item: StatusListItem) => string
}>()
const emit = defineEmits<{ retry: [item: StatusListItem] }>()

const { t, locale } = useI18n()
const { normalizeSettingsError } = useSettingsError()

const list = ref<StatusList>({ items: [], total: 0 })
const pending = ref(true)
const error = ref<string | null>(null)
const offset = ref(0)
const search = ref('')
const sort = ref<TableSort>('platform')
const direction = ref<'asc' | 'desc'>('asc')
let filterTimer: ReturnType<typeof setTimeout> | undefined
let requestId = 0

const isLlmError = computed(() => props.selection.stage === 'llm' && props.selection.bucket === 'error')
// An auction being worked on cannot be restarted.
const canRetry = computed(() => props.retryable && props.selection.bucket !== 'pending'
  && (props.selection.stage !== 'osm' || props.selection.bucket === 'open'))
// The parent remounts per selection, so the stage cannot change underneath.
const activityStage = props.selection.stage === 'crawl' || props.selection.stage === 'llm' ? props.selection.stage : null
const keyOf = (item: { platform: string; externalId: string }) => `${item.platform}:${item.externalId}`
const { activity, load: loadActivity } = activityStage
  ? useAuctionActivity(props.country, activityStage, () => list.value.items.map(keyOf))
  : { activity: ref<AuctionActivity | null>(null), load: async () => {} }
const active = computed(() => activity.value?.active ?? [])
const now = computed(() => activity.value ? Date.parse(activity.value.now) : 0)
// Listed above the table, whatever filter and page show: an auction moves from
// "open" to "in progress" while a run works on it.
const activeKeys = computed(() => new Set(active.value.map(keyOf)))
const rows = computed(() => list.value.items.filter((item) => !activeKeys.value.has(keyOf(item))))
function stateOf(item: StatusListItem) {
  // "Not scheduled" only says something while a run is under way; before one
  // has its candidates, or before the first answer, nothing is known.
  return activity.value?.states[keyOf(item)]
    ?? (activity.value?.running && props.selection.bucket === 'open' ? 'unplanned' as const : undefined)
}
function errorTime(item: StatusListItem): string {
  const at = item.lastErrorAt ?? item.startedAt
  return at ? new Date(at).toLocaleString(locale.value, { dateStyle: 'short', timeStyle: 'short' }) : ''
}
// Failed rows are only now and then part of a run; an empty column would push
// the retry button out of the table.
const showProgress = computed(() => !!activityStage
  && (props.selection.bucket !== 'error' || rows.value.some((item) => stateOf(item))))
const columns = computed(() => [
  { key: 'title', label: 'colTitle', sortable: true },
  { key: 'platform', label: 'colPlatform', sortable: true },
  { key: 'region', label: 'colRegion', sortable: true },
  ...(showProgress.value ? [{ key: 'progress', label: 'colProgress', sortable: false }] : []),
  ...(isLlmError.value ? [{ key: 'failures', label: 'colFailures', sortable: true }] : []),
  // The LLM endpoint resolves messages only for the visible page and cannot sort by them.
  ...(props.selection.bucket === 'error' ? [
    { key: 'errorAt', label: 'colErrorAt', sortable: props.selection.stage !== 'llm' },
    { key: 'error', label: 'colError', sortable: props.selection.stage !== 'llm' },
  ] : []),
] as { key: TableSort; label: string; sortable: boolean }[])

async function load(): Promise<void> {
  const id = ++requestId
  pending.value = true
  try {
    const result = await $fetch<StatusList>(`/api/settings/${props.selection.stage}-status/${props.country}`, {
      query: {
        bucket: props.selection.bucket,
        limit: PAGE_SIZE,
        offset: offset.value,
        search: search.value || undefined,
        sort: sort.value,
        direction: direction.value,
        lang: props.selection.lang,
      },
    })
    if (id !== requestId) return
    if (result.items.length === 0 && offset.value > 0) {
      // Retries emptied the last page; without this step it would stay blank.
      offset.value = Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1) * PAGE_SIZE
      return await load()
    }
    list.value = result
    error.value = null
    void loadActivity()
  } catch (err) {
    if (id === requestId) error.value = normalizeSettingsError(err, t('settings.statusOverview.listLoadError'))
  } finally {
    if (id === requestId) pending.value = false
  }
}

function setSort(column: TableSort): void {
  // Translation errors carry their time as the start of the failed attempt.
  const key = column === 'errorAt' && props.selection.stage === 'translation' ? 'startedAt' : column
  direction.value = sort.value === key && direction.value === 'asc' ? 'desc' : 'asc'
  sort.value = key
  offset.value = 0
  void load()
}

function sortIcon(key: TableSort) {
  if (sort.value !== key && !(key === 'errorAt' && sort.value === 'startedAt')) return ArrowUpDown
  return direction.value === 'asc' ? ArrowUp : ArrowDown
}

function ariaSort(key: TableSort): 'ascending' | 'descending' | 'none' {
  if (sort.value !== key && !(key === 'errorAt' && sort.value === 'startedAt')) return 'none'
  return direction.value === 'asc' ? 'ascending' : 'descending'
}

function changePage(step: number): void {
  offset.value = Math.max(0, offset.value + step * PAGE_SIZE)
  void load()
}

watch(search, () => {
  clearTimeout(filterTimer)
  filterTimer = setTimeout(() => {
    offset.value = 0
    void load()
  }, 250)
})

onMounted(load)
onBeforeUnmount(() => clearTimeout(filterTimer))
defineExpose({ reload: load })
</script>

<template>
  <div class="space-y-3">
    <div class="relative max-w-md">
      <Search class="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
      <ShadcnInput v-model="search" :aria-label="$t('settings.countryOverview.filterHint')" :placeholder="$t('settings.countryOverview.filterPlaceholder')" class="pl-8" />
    </div>
    <section v-if="activityStage && active.length > 0" class="rounded-md border" :aria-label="$t('settings.progress.active', { count: active.length })">
      <h3 class="border-b px-3 py-2 text-sm font-semibold">{{ $t('settings.progress.active', { count: active.length }) }}</h3>
      <ul>
        <li v-for="item in active" :key="keyOf(item)" class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
          <NuxtLink :to="`/admin/auktion/${item.platform}/${item.externalId}`" class="max-w-xs truncate text-sm font-medium hover:underline">{{ item.title || item.externalId }}</NuxtLink>
          <span class="text-xs text-muted-foreground">{{ item.platform }}</span>
          <SettingsAuctionProgress :stage="activityStage" :item="item" :now="now" />
        </li>
      </ul>
    </section>
    <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    <div v-if="pending && list.items.length === 0" class="flex justify-center py-8">
      <Loader2 class="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
    <p v-else-if="!error && list.items.length === 0" class="py-8 text-center text-sm text-muted-foreground">{{ $t('settings.statusOverview.listEmpty') }}</p>
    <div v-else-if="rows.length > 0" class="overflow-x-auto rounded-md border" :class="{ 'opacity-60': pending }" :aria-busy="pending">
      <ShadcnTable>
        <ShadcnTableHeader>
          <ShadcnTableRow>
            <ShadcnTableHead v-for="column in columns" :key="column.key" :aria-sort="column.sortable ? ariaSort(column.key) : undefined">
              <ShadcnButton v-if="column.sortable" type="button" variant="ghost" size="sm" class="-ml-2.5" @click="setSort(column.key)">
                {{ $t(`settings.statusOverview.${column.label}`) }}
                <component :is="sortIcon(column.key)" class="h-3.5 w-3.5" />
              </ShadcnButton>
              <template v-else>{{ $t(`settings.statusOverview.${column.label}`) }}</template>
            </ShadcnTableHead>
            <ShadcnTableHead v-if="canRetry" class="w-10"><span class="sr-only">{{ $t('settings.countryOverview.retryRow') }}</span></ShadcnTableHead>
          </ShadcnTableRow>
        </ShadcnTableHeader>
        <ShadcnTableBody>
          <ShadcnTableRow v-for="item in rows" :key="itemKey(item)">
            <ShadcnTableCell class="truncate" :class="selection.bucket === 'error' ? 'max-w-56' : 'max-w-xs'">
              <NuxtLink :to="`/admin/auktion/${item.platform}/${item.externalId}`" class="font-medium hover:underline">{{ item.title || item.caseNumber }}</NuxtLink>
            </ShadcnTableCell>
            <ShadcnTableCell class="whitespace-nowrap text-xs text-muted-foreground">{{ item.platform }}</ShadcnTableCell>
            <ShadcnTableCell class="whitespace-nowrap text-xs text-muted-foreground">{{ item.region }}</ShadcnTableCell>
            <ShadcnTableCell v-if="activityStage && showProgress" class="min-w-40 whitespace-normal">
              <SettingsAuctionProgress :stage="activityStage" :state="stateOf(item)" :now="now" />
            </ShadcnTableCell>
            <ShadcnTableCell v-if="isLlmError" class="text-xs tabular-nums">{{ item.llmFailures }}</ShadcnTableCell>
            <ShadcnTableCell v-if="selection.bucket === 'error'" class="whitespace-nowrap text-xs tabular-nums">{{ errorTime(item) }}</ShadcnTableCell>
            <ShadcnTableCell v-if="selection.bucket === 'error'" class="min-w-56 max-w-sm whitespace-normal break-words text-xs text-destructive">{{ item.lastErrorMessage }}</ShadcnTableCell>
            <ShadcnTableCell v-if="canRetry" class="text-right">
              <ShadcnButton type="button" variant="ghost" size="icon-sm" :disabled="actionPending !== null" :aria-label="$t('settings.countryOverview.retryRow')" :title="$t('settings.countryOverview.retryRow')" @click="emit('retry', item)">
                <Loader2 v-if="actionPending === itemKey(item)" class="h-4 w-4 animate-spin" />
                <RefreshCw v-else class="h-4 w-4" />
              </ShadcnButton>
            </ShadcnTableCell>
          </ShadcnTableRow>
        </ShadcnTableBody>
      </ShadcnTable>
    </div>
    <div v-if="list.total > PAGE_SIZE" class="flex items-center justify-between text-xs text-muted-foreground">
      <span>{{ $t('settings.statusOverview.pageInfo', { from: offset + 1, to: Math.min(offset + PAGE_SIZE, list.total), total: list.total }) }}</span>
      <div class="flex gap-2">
        <ShadcnButton type="button" variant="ghost" size="sm" :disabled="offset === 0 || pending" @click="changePage(-1)">{{ $t('settings.statusOverview.prevPage') }}</ShadcnButton>
        <ShadcnButton type="button" variant="ghost" size="sm" :disabled="offset + PAGE_SIZE >= list.total || pending" @click="changePage(1)">{{ $t('settings.statusOverview.nextPage') }}</ShadcnButton>
      </div>
    </div>
  </div>
</template>
