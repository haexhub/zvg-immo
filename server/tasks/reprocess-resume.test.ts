import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runReprocess } from '../utils/tasks/reprocess-run'

const settings = vi.hoisted(() => new Map<string, unknown>())
const query = vi.hoisted(() => vi.fn())
vi.mock('../utils/db', () => ({ getPool: vi.fn(() => ({ query })) }))
vi.mock('../utils/app-settings-store', () => ({
  readSetting: vi.fn(async (_db: unknown, key: string) => settings.has(key) ? { value: settings.get(key) } : undefined),
  writeSetting: vi.fn(async (_db: unknown, key: string, value: unknown) => { settings.set(key, value) }),
}))
vi.mock('../utils/tasks/reprocess-run', () => ({ runReprocess: vi.fn() }))
vi.mock('../utils/task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunEnd: vi.fn(), recordTaskRunProgress: vi.fn() }))
vi.mock('../utils/automatic-task-gate', () => ({ isAutomaticLlmEnabled: vi.fn(async () => true) }))
vi.mock('../utils/tasks/reprocess-locked-slice', () => ({ isPlainScheduledRun: vi.fn(() => false), runLockedRetrySlice: vi.fn() }))
vi.mock('../crawlers/registry', () => ({
  ensureEnabledCountriesLoaded: vi.fn(),
  getEnabledCountryCodes: vi.fn(() => ['de', 'fr']),
  isCountryEnabled: vi.fn(() => true),
  platforms: [],
}))
vi.stubGlobal('defineTask', (definition: unknown) => definition)
vi.stubGlobal('useRuntimeConfig', () => ({})) // two lanes

const KEY = 'reprocess_pending_runs'
const STARTED = '2026-12-01T00:00:00.000Z'
const OUTCOME = { candidates: 0, processed: 0, skipped: 0, llmCalls: 0, llmErrors: 0, rulesFalsified: 0, durationMs: 0 }

type Stored = { attempts: number, runs: { id: string, options: Record<string, unknown> }[] }
const stored = () => settings.get(KEY) as Stored | undefined

/** A new process: nothing in memory, only what the settings table holds. */
async function boot() {
  vi.resetModules()
  return await import('./reprocess')
}

/** Runs that hang until released or superseded, as a restart would find them. */
function holdRuns() {
  const releases: (() => void)[] = []
  vi.mocked(runReprocess).mockImplementation((_options, signal) => new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason))
    releases.push(() => resolve(OUTCOME))
  }))
  return releases
}

beforeEach(() => {
  settings.clear()
  vi.clearAllMocks()
  vi.mocked(runReprocess).mockResolvedValue(OUTCOME)
})

describe('resuming reprocess runs that a restart interrupted', () => {
  it('keeps a manual run until it ends, also when it fails', async () => {
    const releases = holdRuns()
    const { runReprocessTask } = await boot()

    const run = runReprocessTask({ country: 'de', force: true, trigger: 'manual' })
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    expect(stored()!.runs.map((r) => r.options)).toEqual([{ country: 'de', force: true, trigger: 'manual' }])
    releases[0]!()
    await run
    expect(stored()!.runs).toEqual([])

    vi.mocked(runReprocess).mockRejectedValue(new Error('boom'))
    await expect(runReprocessTask({ country: 'de', trigger: 'manual' })).rejects.toThrow('boom')
    expect(stored()!.runs).toEqual([])
  })

  it('records progress where the caller stored the run', async () => {
    const { runReprocessTask } = await boot()
    const store = { patch: vi.fn(async () => {}), noteItemStored: vi.fn(async () => {}) }
    vi.mocked(runReprocess).mockImplementation(async (options) => { options!.onAttempted!(); return OUTCOME })

    await runReprocessTask({ country: 'de', trigger: 'manual' }, { queue: true, record: { entry: { id: 'x', attempted: 2 }, store } })

    expect(store.patch).toHaveBeenCalledWith('x', { runStartedAt: expect.any(String) })
    expect(store.patch).toHaveBeenCalledWith('x', { attempted: 3 })
    expect(store.noteItemStored).toHaveBeenCalled()
    expect(stored()).toBeUndefined()
  })

  it('keeps one scheduled run, and drops it once automatic processing is off', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'old', startedAt: STARTED, options: {} }] })
    const releases = holdRuns()
    const app = await boot()

    void app.runReprocessTask({})
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    expect(stored()!.runs).toHaveLength(1)
    expect(stored()!.runs[0]!.id).not.toBe('old')

    const next = await boot()
    const { isAutomaticLlmEnabled } = await import('../utils/automatic-task-gate')
    vi.mocked(isAutomaticLlmEnabled).mockResolvedValueOnce(false)
    await next.resumeReprocessRuns()

    expect(releases).toHaveLength(1)
    expect(stored()!.runs).toEqual([])
  })

  it('replaces an extraction follow-up of the same country with a manual run', async () => {
    const followUp = (country: string) => ({ id: country, startedAt: STARTED, followUp: 'extraction', options: { country } })
    settings.set('enrich_pending_runs', { attempts: 0, runs: [followUp('de'), followUp('fr')] })
    holdRuns()
    const { runReprocessTask } = await boot()

    void runReprocessTask({ country: 'de', trigger: 'manual' })

    await vi.waitFor(() => expect((settings.get('enrich_pending_runs') as Stored).runs.map((r) => r.id)).toEqual(['fr']))
  })

  it('drops a superseded run as soon as the newer one is stored', async () => {
    // The older one ignores the abort, like a run waiting for the provider.
    const releases: (() => void)[] = []
    vi.mocked(runReprocess).mockImplementation(() => new Promise((resolve) => { releases.push(() => resolve(OUTCOME)) }))
    const { runReprocessTask } = await boot()

    void runReprocessTask({ country: 'de', trigger: 'manual' }).catch(() => {})
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    void runReprocessTask({ country: 'de', force: true, trigger: 'manual' })

    await vi.waitFor(() => expect(stored()!.runs.map((r) => r.options.force)).toEqual([true]))
    releases[0]!()
  })

  it('runs them again with their options, skipping only what a started one attempted', async () => {
    settings.set(KEY, { attempts: 0, runs: [
      { id: 'a', startedAt: STARTED, runStartedAt: STARTED, attempted: 4, options: { country: 'de', force: true, trigger: 'manual' } },
      { id: 'b', startedAt: STARTED, options: { country: 'de', failedOnly: true, trigger: 'manual' } },
    ] })
    const releases = holdRuns()
    const app = await boot()

    const resumed = app.resumeReprocessRuns()

    // Same country: one after the other, the second not superseding the first.
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    expect(vi.mocked(runReprocess).mock.calls[0]![0]).toMatchObject({ force: true, attemptedBefore: STARTED, alreadyAttempted: 4 })
    releases[0]!()
    await vi.waitFor(() => expect(releases).toHaveLength(2))
    // It never left the queue, so nothing counts against it.
    expect(vi.mocked(runReprocess).mock.calls[1]![0]).toMatchObject({ failedOnly: true, attemptedBefore: undefined, alreadyAttempted: 0 })
    releases[1]!()
    await resumed
    expect(stored()!.runs).toEqual([])
  })

  it('holds its place while it waits, so a boot run skips and a manual one replaces it', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'a', startedAt: STARTED, options: {} }] })
    const app = await boot()

    const resumed = app.resumeReprocessRuns(60_000)
    await vi.waitFor(() => expect(app.isReprocessActive()).toBe(true))
    await app.runReprocessTask({})
    expect(runReprocess).not.toHaveBeenCalled()

    await app.runReprocessTask({ country: 'de', trigger: 'manual' })
    await resumed
    expect(vi.mocked(runReprocess).mock.calls.map(([options]) => options!.country)).toEqual(['de'])
    expect(stored()!.runs).toEqual([])
  })

  it('repeats no locked-auction slice in a resumed run', async () => {
    const slice = await import('../utils/tasks/reprocess-locked-slice')
    vi.mocked(slice.isPlainScheduledRun).mockReturnValue(true)
    settings.set(KEY, { attempts: 0, runs: [{ id: 'a', startedAt: STARTED, runStartedAt: STARTED, options: {} }] })

    await (await boot()).resumeReprocessRuns()

    const resumed = await import('../utils/tasks/reprocess-locked-slice')
    expect(resumed.runLockedRetrySlice).not.toHaveBeenCalled()
    expect(runReprocess).toHaveBeenCalledTimes(1)
  })

  it('resumes at once, waits longer without progress, and gives up after twenty boots', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'a', startedAt: STARTED, options: {} }] })
    vi.resetModules()
    const { planReprocessResume } = await import('../utils/tasks/reprocess-resume')

    const delays = []
    for (let i = 0; i < 20; i++) delays.push((await planReprocessResume())! / 60_000)

    expect(delays.slice(0, 7)).toEqual([0, 1, 2, 4, 8, 10, 10])
    await expect(planReprocessResume()).resolves.toBeNull()
    expect(stored()!.runs).toEqual([])
  })
})

describe('what a resumed run still has to do', () => {
  const rows = [{ platform: 'p', external_id: '1', country: 'de' }]

  async function find(options: Record<string, unknown>) {
    query.mockReset()
    query.mockResolvedValue({ rows })
    const { findRemainingCandidates } = await import('../utils/tasks/reprocess-resume')
    return await findRemainingCandidates(options, ['de'])
  }

  it('leaves out attempted auctions and takes them off the limit', async () => {
    await expect(find({ force: true, limit: 10, attemptedBefore: STARTED, alreadyAttempted: 7 })).resolves.toMatchObject([{ externalId: '1' }])
    const [sql, params] = query.mock.calls[0]!
    expect(sql).toContain('s.llm_last_attempted_at < $')
    expect(params).toContain(STARTED)
    expect(params.at(-1)).toBe(3)
  })

  it('does nothing once the limit is used up', async () => {
    await expect(find({ limit: 10, alreadyAttempted: 10 })).resolves.toEqual([])
    expect(query).not.toHaveBeenCalled()
  })

  it('filters locked auctions the same way', async () => {
    await find({ failedOnly: true, attemptedBefore: STARTED })
    expect(query.mock.calls[0]![0]).toContain('s.llm_last_attempted_at < $')
  })

  it('does not filter a run that was never interrupted', async () => {
    await find({ country: 'de' })
    expect(query.mock.calls[0]![0]).not.toContain('s.llm_last_attempted_at <')
  })
})
