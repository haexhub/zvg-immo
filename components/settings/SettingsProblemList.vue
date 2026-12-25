<script setup lang="ts">
// What needs attention, on top of the overview. A source that cannot be read
// is named: silence would look like "no problem".
import { CircleCheck, Loader2, TriangleAlert } from 'lucide-vue-next'
import { useLlmStop } from '~/composables/settings/useLlmStop'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { collectProblems, problemKey, type ProblemSources, type SettingsProblem } from '~/lib/settings-problems'

const VISIBLE_AUCTION_PROBLEMS = 5

const props = defineProps<{
  countries: ProblemSources['countries']
  countriesError: string | null
  refreshCountries: () => Promise<void>
}>()

const { t, locale } = useI18n()
const countryLabel = useCountryLabel()
const { llmBatchJobs, llmBatchJobsError, loadLlmBatchJobs } = useSettingsTaskOverview()
const { stopped, pending: stopPending, error: stopError, load: loadStop, setStopped } = useLlmStop()
const { error: operationsError, run: runOperations } = useSettingsAction()
const { error: outboundError, run: runOutbound } = useSettingsAction()
const operations = ref<ProblemSources['operations']>(null)
const outbound = ref<ProblemSources['outbound']>(null)
const showAll = ref(false)

const problems = computed(() => collectProblems({
  llmStopped: stopped.value,
  operations: operations.value,
  runs: llmBatchJobs.value,
  outbound: outbound.value,
  countries: props.countries,
}))
const general = computed(() => problems.value.filter((problem) => problem.kind !== 'auctions'))
const auctions = computed(() => problems.value.filter((problem) => problem.kind === 'auctions'))
const visibleAuctions = computed(() => (showAll.value ? auctions.value : auctions.value.slice(0, VISIBLE_AUCTION_PROBLEMS)))

const unavailable = computed(() => ([
  ['countries', props.countriesError],
  ['runs', llmBatchJobsError.value],
  ['llmStop', stopError.value],
  ['operations', operationsError.value],
  ['outbound', outboundError.value],
] as const).filter((entry) => entry[1]))
const loading = computed(() => unavailable.value.length === 0
  && [props.countries, llmBatchJobs.value, stopped.value, operations.value, outbound.value].some((source) => source === null))

const TARGETS = { migration: '/settings/system', host: '/settings/system', run: '/settings/runs', messages: '/settings/messages' } as const

function text(problem: SettingsProblem): string {
  switch (problem.kind) {
    case 'run': return t('settings.problems.run', { name: t(`settings.runs.names.${problem.run}`) })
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

async function load(): Promise<void> {
  await Promise.all([
    loadLlmBatchJobs(),
    loadStop(),
    runOperations(() => $fetch<NonNullable<ProblemSources['operations']>>('/api/settings/operations', { cache: 'no-store' }), 'settings.operations.loadError')
      .then((result) => { if (result) operations.value = result }),
    runOutbound(() => $fetch<NonNullable<ProblemSources['outbound']>>('/api/settings/outbound-deliveries', { cache: 'no-store' }), 'settings.outbound.loadError')
      .then((result) => { if (result) outbound.value = result }),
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

    <ul v-if="problems.length > 0" class="divide-y rounded-lg border">
      <li v-for="problem in general" :key="problemKey(problem)" class="flex gap-3 p-4">
        <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1 basis-56 space-y-1">
            <p class="text-sm font-medium">{{ text(problem) }}</p>
            <SettingsMessageDetails v-if="'message' in problem && problem.message" :text="problem.message" variant="muted" />
          </div>
          <Button v-if="problem.kind === 'llmStopped'" type="button" variant="outline" size="sm" :disabled="stopPending" @click="setStopped(false)">
            {{ $t('settings.llmKillSwitch.release') }}
          </Button>
          <Button v-else-if="problem.kind in TARGETS" as-child variant="outline" size="sm">
            <NuxtLink :to="TARGETS[problem.kind as keyof typeof TARGETS]">{{ $t('settings.problems.show') }}</NuxtLink>
          </Button>
        </div>
      </li>
      <li v-for="problem in visibleAuctions" :key="problemKey(problem)" class="flex gap-3 p-4">
        <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <SettingsProblemRow v-if="problem.kind === 'auctions'" class="min-w-0 flex-1" :problem="problem" :text="text(problem)" :refresh="refreshCountries" />
      </li>
    </ul>
    <Button v-if="auctions.length > VISIBLE_AUCTION_PROBLEMS" type="button" variant="ghost" size="sm" @click="showAll = !showAll">
      {{ showAll ? $t('settings.problems.less') : $t('settings.problems.more', { count: auctions.length - VISIBLE_AUCTION_PROBLEMS }) }}
    </Button>
  </section>
</template>
