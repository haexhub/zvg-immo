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
vi.mock('../utils/tasks/reprocess-locked-slice', () => ({ isPlainScheduledRun: () => false, runLockedRetrySlice: vi.fn() }))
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

  it('stores neither scheduled runs nor runs stored elsewhere', async () => {
    const { runReprocessTask } = await boot()

    await runReprocessTask({})
    await runReprocessTask({ country: 'de', trigger: 'manual' }, { queue: true, stored: true })

    expect(stored()).toBeUndefined()
  })

  it('forgets a run that a newer one superseded', async () => {
    const releases = holdRuns()
    const { runReprocessTask } = await boot()

    const older = runReprocessTask({ country: 'de', trigger: 'manual' }).catch(() => {})
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    void runReprocessTask({ country: 'de', force: true, trigger: 'manual' })
    await older

    await vi.waitFor(() => expect(releases).toHaveLength(2))
    expect(stored()!.runs.map((r) => r.options.force)).toEqual([true])
  })

  it('runs them again with their options, skipping what they already attempted', async () => {
    settings.set(KEY, { attempts: 0, runs: [
      { id: 'a', startedAt: STARTED, options: { country: 'de', force: true, trigger: 'manual' } },
      { id: 'b', startedAt: STARTED, options: { country: 'de', failedOnly: true, trigger: 'manual' } },
    ] })
    const releases = holdRuns()
    const app = await boot()

    const resumed = app.resumeReprocessRuns()

    // Same country: one after the other, the second not superseding the first.
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    expect(vi.mocked(runReprocess).mock.calls[0]![0]).toEqual({ country: 'de', force: true, trigger: 'manual', attemptedBefore: STARTED })
    releases[0]!()
    await vi.waitFor(() => expect(releases).toHaveLength(2))
    releases[1]!()
    await resumed
    expect(stored()!.runs).toEqual([])
  })

  it('gives up after twenty boots without progress', async () => {
    settings.set(KEY, { attempts: 20, runs: [{ id: 'a', startedAt: STARTED, options: { trigger: 'manual' } }] })

    await (await boot()).resumeReprocessRuns()

    expect(runReprocess).not.toHaveBeenCalled()
    expect(stored()!.runs).toEqual([])
  })
})

describe('what a resumed run still has to do', () => {
  const opts = { country: 'de', force: true, limit: 10, attemptedBefore: STARTED }
  const rows = [{ platform: 'p', external_id: '1', country: 'de' }]

  async function find(done: number, options: Record<string, unknown> = opts) {
    query.mockReset()
    query.mockImplementation(async (sql: string) => ({ rows: sql.includes('count(*)') ? [{ n: done }] : rows }))
    const { findRemainingCandidates } = await import('../utils/tasks/reprocess-resume')
    return await findRemainingCandidates(options, ['de'])
  }

  it('leaves out attempted auctions and takes them off the limit', async () => {
    await expect(find(7)).resolves.toMatchObject({ done: 7, candidates: [{ externalId: '1' }] })
    const [sql, params] = query.mock.calls[1]!
    expect(sql).toContain('s.llm_last_attempted_at < $')
    expect(params).toContain(STARTED)
    expect(params.at(-1)).toBe(3)
  })

  it('does nothing once the limit is used up', async () => {
    await expect(find(10)).resolves.toEqual({ done: 10, candidates: [] })
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('filters locked auctions the same way', async () => {
    await find(0, { failedOnly: true, attemptedBefore: STARTED })
    expect(query.mock.calls.at(-1)![0]).toContain('s.llm_last_attempted_at < $')
  })

  it('neither counts nor filters for a run that was never interrupted', async () => {
    await expect(find(7, { country: 'de' })).resolves.toMatchObject({ done: 0 })
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0]![0]).not.toContain('s.llm_last_attempted_at <')
  })
})
