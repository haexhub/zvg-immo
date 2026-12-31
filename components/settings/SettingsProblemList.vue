<script setup lang="ts">
// What needs attention, on top of the overview. A source that cannot be read
// is named: silence would look like "no problem".
import { CircleCheck, Loader2, TriangleAlert } from '@lucide/vue'
import { useCountryStatusActions } from '~/composables/settings/useCountryStatusActions'
import { useLlmStop } from '~/composables/settings/useLlmStop'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { formatMetric } from '~/lib/dashboard-format'
import { collectProblems, serverIncomplete, problemKey, type ProblemSources, type SettingsProblem } from '~/lib/settings-problems'
import { countrySelectionQuery } from '~/lib/settings-status'
import type { HostPauseList } from '~/server/utils/host-pause-list'
import type { ErrorReason, StatusErrorReasons } from '~/server/utils/status-error-reasons'

type AuctionProblem = Extract<SettingsProblem, { kind: 'auctions' }>

const VISIBLE_AUCTION_PROBLEMS = 5

const props = defineProps<{
  countries: ProblemSources['countries']
  countriesError: string | null
  refreshCountries: () => Promise<void>
}>()

const { t, locale } = useI18n()
const countryLabel = useCountryLabel()
const { llmBatchJobs, llmBatchJobsError, loadLlmBatchJobs, isRunBusy } = useSettingsTaskOverview()
const { stopped, pending: stopPending, error: stopError, saveError: stopSaveError, load: loadStop, setStopped } = useLlmStop()
const { error: operationsError, run: runOperations } = useSettingsAction()
const { error: outboundError, run: runOutbound } = useSettingsAction()
const { error: hostPausesError, run: runHostPauses } = useSettingsAction()
const operations = ref<ProblemSources['operations']>(null)
const { error: serverError, run: runServer } = useSettingsAction()
const server = ref<ProblemSources['server']>(null)
const hostPauses = ref<ProblemSources['hostPauses']>(null)
/** The list arrived, but one of its sources could not be read. */
const hostPausesPartError = ref<string | null>(null)
const outbound = ref<ProblemSources['outbound']>(null)
const showAll = ref(false)
// Kept here instead of per row: a row disappears as soon as its failures are
// being retried, and its message and polling would go with it.
const retried = ref<{ key: string; country: string; text: string }>({ key: '', country: '', text: '' })
const { actionPending, actionError, actionStarted, retryBucket } = useCountryStatusActions(() => retried.value.country, props.refreshCountries, () => false)

async function retry(problem: AuctionProblem): Promise<void> {
  if (actionPending.value) return
  retried.value = { key: problemKey(problem), country: problem.country, text: text(problem) }
  await retryBucket(problem.selection, 'error')
}

/** A second extraction would abort the first one, whatever its country. */
function retryBlocked(problem: AuctionProblem): boolean {
  return problem.selection.stage === 'llm' && isRunBusy('reprocess')
}

const problems = computed(() => collectProblems({
  llmStopped: stopped.value,
  operations: operations.value,
  runs: llmBatchJobs.value,
  outbound: outbound.value,
  hostPauses: hostPauses.value,
  server: server.value,
  countries: props.countries,
}))
const general = computed(() => problems.value.filter((problem) => problem.kind !== 'auctions'))
const auctions = computed(() => problems.value.filter((problem): problem is AuctionProblem => problem.kind === 'auctions'))
const visibleAuctions = computed(() => (showAll.value ? auctions.value : auctions.value.slice(0, VISIBLE_AUCTION_PROBLEMS)))

const unavailable = computed(() => ([
  ['countries', props.countriesError],
  ['runs', llmBatchJobsError.value],
  ['llmStop', stopError.value],
  ['operations', operationsError.value],
  ['outbound', outboundError.value],
  ['server', serverError.value || (server.value && serverIncomplete(server.value))],
  ['hostPauses', hostPausesError.value || hostPausesPartError.value],
] as const).filter((entry) => entry[1]))
const loading = computed(() => unavailable.value.length === 0
  && [props.countries, llmBatchJobs.value, stopped.value, operations.value, outbound.value, hostPauses.value, server.value].some((source) => source === null))

const TARGETS = { migration: '/settings/system', host: '/settings/system', resource: '/settings/dashboard', run: '/settings/runs', llmFailing: '/settings/ai?view=access', messages: '/settings/messages' } as const

function text(problem: SettingsProblem): string {
  switch (problem.kind) {
    case 'resource': return t(`settings.problems.resource.${problem.level}`, {
      name: t(`settings.dashboard.metrics.${problem.metric}`),
      value: formatMetric(problem.metric, problem.value, locale.value),
    })
    case 'run': return t('settings.problems.run', { name: t(`settings.runs.names.${problem.run}`) })
    case 'hostPaused': return t('settings.problems.hostPaused', {
      host: problem.host,
      until: new Date(problem.until).toLocaleString(locale.value, { dateStyle: 'short', timeStyle: 'short' }),
    })
    case 'messages': return t('settings.problems.messages', { count: problem.count.toLocaleString(locale.value) }, problem.count)
    case 'auctions': {
      const { stage, lang } = problem.selection
      return t('settings.problems.auctions', {
        country: countryLabel(problem.country),
        stage: lang ? t('settings.stages.translationTo', { lang: lang.toUpperCase() }) : t(`settings.stages.${stage}`),
        count: problem.count.toLocaleString(locale.value),
      }, problem.count)
    }
    default: return t(`settings.problems.${problem.kind}`)
  }
}

const reasons = ref<StatusErrorReasons | null>(null)

/** Only crawling and AI extraction record why an auction failed. */
function reason({ country, selection }: AuctionProblem): ErrorReason | null {
  return selection.stage === 'crawl' || selection.stage === 'llm' ? reasons.value?.[selection.stage][country] ?? null : null
}

// Follows the counts it explains. Without an answer only this hint is missing.
watch(() => props.countries, async () => {
  if (!auctions.value.some(({ selection }) => selection.stage === 'crawl' || selection.stage === 'llm')) return
  const result = await $fetch<StatusErrorReasons>('/api/settings/status-error-reasons', { cache: 'no-store' }).catch(() => null)
  if (result) reasons.value = result
}, { immediate: true })

async function load(): Promise<void> {
  await Promise.all([
    loadLlmBatchJobs(),
    loadStop(),
    runOperations(() => $fetch<NonNullable<ProblemSources['operations']>>('/api/settings/operations', { cache: 'no-store' }), 'settings.operations.loadError')
      .then((result) => { if (result) operations.value = result }),
    runOutbound(() => $fetch<NonNullable<ProblemSources['outbound']>>('/api/settings/outbound-deliveries', { cache: 'no-store' }), 'settings.outbound.loadError')
      .then((result) => { if (result) outbound.value = result }),
    runServer(() => $fetch<NonNullable<ProblemSources['server']>>('/api/settings/dashboard/server', { cache: 'no-store' }), 'settings.dashboard.loadError')
      .then((result) => { if (result) server.value = result }),
    runHostPauses(() => $fetch<HostPauseList>('/api/settings/host-pauses', { cache: 'no-store' }), 'settings.problems.hostPausesLoadError')
      .then((result) => {
        if (!result) return
        hostPauses.value = result.pauses
        hostPausesPartError.value = result.error
      }),
  ])
}

onMounted(load)
defineExpose({ reload: load })
</script>

<template>
  <section class="space-y-3">
    <h2 class="text-lg font-semibold">{{ $t('settings.problems.title') }}</h2>

    <div v-if="unavailable.length > 0" role="alert" class="space-y-1 text-sm text-destructive">
      <p v-for="[source, message] in unavailable" :key="source">{{ $t('settings.problems.unavailable', { source: $t(`settings.problems.sources.${source}`), message }) }}</p>
    </div>

    <p v-if="loading && problems.length === 0" class="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 class="h-4 w-4 animate-spin" /> {{ $t('settings.problems.checking') }}
    </p>
    <p v-else-if="problems.length === 0 && unavailable.length === 0" class="flex items-center gap-2 text-sm text-success">
      <CircleCheck class="h-4 w-4" /> {{ $t('settings.problems.none') }}
    </p>

    <p v-if="stopSaveError" role="alert" class="text-sm text-destructive">{{ stopSaveError }}</p>
    <p v-if="actionError" role="alert" class="text-sm text-destructive">{{ retried.text }}: {{ actionError }}</p>
    <p v-else-if="actionStarted" role="status" class="text-sm text-success">{{ retried.text }}: {{ actionStarted }}</p>
    <p v-if="visibleAuctions.some(retryBlocked)" class="text-xs text-muted-foreground">{{ $t('settings.problems.extractionBusy') }}</p>

    <ul v-if="problems.length > 0" class="divide-y rounded-lg border">
      <li v-for="problem in general" :key="problemKey(problem)" class="flex gap-3 p-4">
        <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1 basis-56 space-y-1">
            <p class="text-sm font-medium">{{ text(problem) }}</p>
            <SettingsMessageDetails v-if="'message' in problem && problem.message" :text="problem.message" variant="muted" />
          </div>
          <ShadcnButton v-if="problem.kind === 'llmStopped'" type="button" variant="outline" size="sm" :disabled="stopPending" @click="setStopped(false)">
            {{ $t('settings.llmKillSwitch.release') }}
          </ShadcnButton>
          <ShadcnButton v-else-if="problem.kind in TARGETS" as-child variant="outline" size="sm">
            <NuxtLink :to="TARGETS[problem.kind as keyof typeof TARGETS]">{{ $t('settings.problems.show') }}</NuxtLink>
          </ShadcnButton>
        </div>
      </li>
      <li v-for="problem in visibleAuctions" :key="problemKey(problem)" class="flex gap-3 p-4">
        <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <div class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1 basis-56 space-y-1">
            <p class="text-sm">{{ text(problem) }}</p>
            <p v-if="reason(problem)" class="break-words text-xs text-muted-foreground">
              {{ $t('settings.problems.reason', { message: reason(problem)!.message, count: reason(problem)!.count.toLocaleString(locale) }) }}
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <ShadcnButton
              type="button"
              variant="outline"
              size="sm"
              :disabled="actionPending !== null || retryBlocked(problem)"
              :title="retryBlocked(problem) ? $t('settings.problems.extractionBusy') : undefined"
              @click="retry(problem)"
            >
              <Loader2 v-if="actionPending !== null && retried.key === problemKey(problem)" class="h-4 w-4 animate-spin" />
              {{ $t('settings.problems.retry') }}
            </ShadcnButton>
            <ShadcnButton as-child variant="outline" size="sm">
              <NuxtLink :to="{ path: `/settings/countries/${problem.country}`, query: countrySelectionQuery({ ...problem.selection, bucket: 'error' }) }">{{ $t('settings.problems.show') }}</NuxtLink>
            </ShadcnButton>
          </div>
        </div>
      </li>
    </ul>
    <ShadcnButton v-if="auctions.length > VISIBLE_AUCTION_PROBLEMS" type="button" variant="ghost" size="sm" @click="showAll = !showAll">
      {{ showAll ? $t('settings.problems.less') : $t('settings.problems.more', { count: auctions.length - VISIBLE_AUCTION_PROBLEMS }) }}
    </ShadcnButton>
  </section>
</template>
