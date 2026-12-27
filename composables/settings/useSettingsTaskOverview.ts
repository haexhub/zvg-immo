import type { LlmProvider } from '~/server/utils/app-settings'
import { SETTINGS_RUNS, type SettingsRunKey } from '~/lib/settings-runs'
import { useSettingsError } from './useSettingsError'

export interface LlmBatchJobOverviewItem {
  provider: LlmProvider
  jobName: string
  source: 'reprocess' | 'translation'
  status: string
  itemCount: number
  pendingCount: number
  requestKeys: string[]
  submittedAt: string
  updatedAt: string
  errorMessage?: string | null
}

// Consecutive recentJobs entries sharing the same status/source/provider/
// errorMessage get folded into one group — a crash-loop-style burst of
// identical failures (see reprocess-bootstrap.ts) otherwise renders as N
// near-duplicate cards instead of one "N× failed" summary.
export interface LlmBatchJobGroup {
  key: string
  status: string
  source: LlmBatchJobOverviewItem['source']
  provider: LlmBatchJobOverviewItem['provider']
  errorMessage: string | null
  totalItems: number
  // recentJobs is sorted newest-first, so the first job pushed into a group
  // is the newest and the last one pushed is the oldest — kept as their own
  // fields (rather than jobs[0]/jobs.at(-1)) so templates don't need
  // possibly-undefined array-index checks for a group that's never empty.
  newestJob: LlmBatchJobOverviewItem
  oldestJob: LlmBatchJobOverviewItem
  jobs: LlmBatchJobOverviewItem[]
}

interface LlmBatchCapability {
  ok: boolean
  source: 'config' | 'attempt'
  message?: string | null
  checkedAt: string
}

interface TaskRunStatus {
  status: 'idle' | 'running' | 'done' | 'failed'
  startedAt: string | null
  finishedAt: string | null
  lastResult: Record<string, any> | null
  lastError: string | null
  lastWarning?: string | null
  lastLlmError?: string | null
  progress?: Record<string, number | string | null>
  progressByCountry?: Record<string, Record<string, number | string | null>> | null
}

export interface LlmBatchJobsOverview {
  totalJobs: number
  totalRequests: number
  jobs: LlmBatchJobOverviewItem[]
  recentJobs: LlmBatchJobOverviewItem[]
  backlog: {
    readyRequests: number
    neverExtracted: number
    lowConfidenceRules: number
    missingLlmFields: number
    orphanedBatchMarkers: number
    failedLimit: number
    sampleRequestKeys: string[]
    orphanedRequestKeys: string[]
  }
  backlogByCountry: Record<string, { readyRequests: number; failedLimit: number }>
  capabilities: Partial<Record<LlmProvider, LlmBatchCapability>>
  enrichStatus: TaskRunStatus
  reprocessStatus: TaskRunStatus
  externalEnrichmentStatus: TaskRunStatus
  offloadImagesStatus?: TaskRunStatus
  copernicusEffisImportStatus?: TaskRunStatus
  euFloodRiskImportStatus?: TaskRunStatus
  eurostatTourismNutsImportStatus?: TaskRunStatus
  geoFeaturesStatus?: TaskRunStatus
  geoMetricsStatus?: TaskRunStatus
}

let progressPollTimer: ReturnType<typeof setInterval> | null = null
// A freshly-triggered detached task can take a moment (config lookup, the
// exclusive-task guard) before it records "running" — if that hasn't landed
// yet on the first tick, anyTrackedTaskRunning() still reads the old idle
// status and would stop polling before the run was ever observed. Polling
// keeps going, up to this grace period, until running has been seen at
// least once; after that it stops on the next idle tick same as before.
const PROGRESS_POLL_GRACE_MS = 30_000
let progressPollObservedRunning = false
let progressPollStartedAt = 0
// A failed refresh keeps the last snapshot, whose stale "running" status
// would otherwise keep a broken endpoint polled every 3 s indefinitely.
const PROGRESS_POLL_MAX_FAILURES = 10
let progressPollFailures = 0
// Module-scope, not useState: several settings cards call loadLlmBatchJobs()
// from their own onMounted, all firing in the same tick — without this,
// every /settings page load fired the same expensive endpoint 4x in
// parallel. Cleared once the in-flight request settles, so a later call
// still gets a fresh fetch.
let loadLlmBatchJobsInFlight: Promise<void> | null = null

function formatBatchDate(iso: string | null): string {
  if (!iso) return '-'
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : iso
}

export function useSettingsTaskOverview() {
  const { t } = useI18n()
  const { normalizeSettingsError } = useSettingsError()

  const llmBatchJobs = useState<LlmBatchJobsOverview | null>('settings-llm-batch-jobs', () => null)
  const llmBatchJobsPending = useState('settings-llm-batch-jobs-pending', () => false)
  const llmBatchJobsError = useState<string | null>('settings-llm-batch-jobs-error', () => null)

  const runningTaskCount = computed(() => {
    const overview = llmBatchJobs.value
    if (!overview) return 0
    return SETTINGS_RUNS.filter((run) => overview[run.status]?.status === 'running').length
  })

  /** Runs started here that the server has not reported yet, with the start
   *  time it reported before. The endpoint caches for a few seconds, so its
   *  first answer after a start still shows the old state. */
  const startingRuns = useState<Partial<Record<SettingsRunKey, string | null>>>('settings-starting-runs', () => ({}))

  function startedAtOf(key: SettingsRunKey): string | null {
    const run = SETTINGS_RUNS.find((item) => item.key === key)!
    return llmBatchJobs.value?.[run.status]?.startedAt ?? null
  }

  /** Running or just started: a second manual start would abort the first. */
  function isRunBusy(key: SettingsRunKey): boolean {
    const run = SETTINGS_RUNS.find((item) => item.key === key)!
    return key in startingRuns.value || llmBatchJobs.value?.[run.status]?.status === 'running'
  }

  function settleStartingRuns(): void {
    startingRuns.value = Object.fromEntries(Object.entries(startingRuns.value)
      .filter(([key, before]) => startedAtOf(key as SettingsRunKey) === before))
  }

  function anyTrackedTaskRunning(): boolean {
    return runningTaskCount.value > 0
  }

  /** Runs are detached: counters are only final once the last one is over. */
  function onRunsFinished(callback: () => void): void {
    watch(runningTaskCount, (count, before) => {
      if (before > 0 && count === 0) callback()
    })
  }

  const llmBatchBacklog = computed(() => llmBatchJobs.value?.backlog ?? {
    readyRequests: 0,
    neverExtracted: 0,
    lowConfidenceRules: 0,
    missingLlmFields: 0,
    orphanedBatchMarkers: 0,
    failedLimit: 0,
    sampleRequestKeys: [],
    orphanedRequestKeys: [],
  })

  const llmBatchBacklogByCountry = computed(() => llmBatchJobs.value?.backlogByCountry ?? {})

  const llmBatchRecentGroups = computed<LlmBatchJobGroup[]>(() => {
    const groups: LlmBatchJobGroup[] = []
    for (const job of llmBatchJobs.value?.recentJobs ?? []) {
      const last = groups[groups.length - 1]
      if (
        job.errorMessage &&
        last?.errorMessage === job.errorMessage &&
        last.status === job.status &&
        last.source === job.source &&
        last.provider === job.provider
      ) {
        last.jobs.push(job)
        last.totalItems += job.itemCount
        last.oldestJob = job
        continue
      }
      groups.push({
        key: job.jobName,
        status: job.status,
        source: job.source,
        provider: job.provider,
        errorMessage: job.errorMessage ?? null,
        totalItems: job.itemCount,
        newestJob: job,
        oldestJob: job,
        jobs: [job],
      })
    }
    return groups
  })

  async function loadLlmBatchJobs(): Promise<void> {
    if (loadLlmBatchJobsInFlight) return loadLlmBatchJobsInFlight
    loadLlmBatchJobsInFlight = (async () => {
      llmBatchJobsPending.value = true
      try {
        const featuresBefore = llmBatchJobs.value?.geoFeaturesStatus?.status
        llmBatchJobs.value = await $fetch<LlmBatchJobsOverview>('/api/settings/llm-batch-jobs', { cache: 'no-store' })
        llmBatchJobsError.value = null
        settleStartingRuns()
        // Measuring follows a finished build, but this answer may fall in
        // between: without this, polling would stop there.
        const features = llmBatchJobs.value.geoFeaturesStatus
        if (featuresBefore === 'running' && features?.status !== 'running' && !features?.lastError && !isRunBusy('geoMetrics')) {
          startProgressPolling('geoMetrics')
        }
        if (!progressPollTimer && anyTrackedTaskRunning()) {
          startProgressPolling()
          // Running was already observed here, so no grace window is needed.
          progressPollObservedRunning = true
        }
      } catch (err) {
        llmBatchJobsError.value = normalizeSettingsError(err, t('settings.llmBatch.loadError'))
      } finally {
        llmBatchJobsPending.value = false
      }
    })().finally(() => {
      loadLlmBatchJobsInFlight = null
    })
    return loadLlmBatchJobsInFlight
  }

  function startProgressPolling(started?: SettingsRunKey): void {
    if (started) startingRuns.value = { ...startingRuns.value, [started]: startedAtOf(started) }
    // Every call announces a freshly-triggered task, so the grace window
    // restarts even while the timer already polls an earlier run — otherwise
    // observedRunning left over from that run stops polling on the first idle
    // tick, before the new task got to record "running".
    progressPollObservedRunning = false
    progressPollStartedAt = Date.now()
    progressPollFailures = 0
    if (progressPollTimer) return
    progressPollTimer = setInterval(async () => {
      await loadLlmBatchJobs()
      if (llmBatchJobsError.value) {
        if (++progressPollFailures >= PROGRESS_POLL_MAX_FAILURES) stopProgressPolling()
        return
      }
      progressPollFailures = 0
      if (Date.now() - progressPollStartedAt >= PROGRESS_POLL_GRACE_MS) startingRuns.value = {}
      if (anyTrackedTaskRunning()) {
        progressPollObservedRunning = true
        return
      }
      if (!progressPollObservedRunning && Date.now() - progressPollStartedAt < PROGRESS_POLL_GRACE_MS) return
      stopProgressPolling()
    }, 3000)
  }

  function stopProgressPolling(): void {
    if (progressPollTimer) {
      clearInterval(progressPollTimer)
      progressPollTimer = null
    }
    progressPollObservedRunning = false
    startingRuns.value = {}
  }

  return {
    llmBatchJobs,
    llmBatchJobsPending,
    llmBatchJobsError,
    llmBatchBacklog,
    llmBatchBacklogByCountry,
    llmBatchRecentGroups,
    formatBatchDate,
    loadLlmBatchJobs,
    startProgressPolling,
    stopProgressPolling,
    runningTaskCount,
    anyTrackedTaskRunning,
    onRunsFinished,
    isRunBusy,
  }
}
