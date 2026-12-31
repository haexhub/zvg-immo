import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isAutomaticCrawlingEnabled } from '../utils/automatic-task-gate'
import { runEnrich } from '../utils/tasks/enrich-worker'

const settings = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../utils/db', () => ({ getPool: vi.fn(() => ({})) }))
vi.mock('../utils/app-settings-store', () => ({
  readSetting: vi.fn(async (_db: unknown, key: string) => settings.has(key) ? { value: settings.get(key) } : undefined),
  writeSetting: vi.fn(async (_db: unknown, key: string, value: unknown) => { settings.set(key, value) }),
}))
vi.mock('../utils/tasks/enrich-worker', () => ({ runEnrich: vi.fn() }))
vi.mock('../utils/task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunEnd: vi.fn(), recordTaskRunProgress: vi.fn() }))
vi.mock('../utils/automatic-task-gate', () => ({ isAutomaticCrawlingEnabled: vi.fn(async () => true) }))
vi.mock('../crawlers/registry', () => ({
  ensureEnabledCountriesLoaded: vi.fn(),
  listRegions: vi.fn(() => []),
  platforms: [],
}))
vi.mock('~/server/tasks/reprocess', () => ({ runReprocessTask: vi.fn(async () => ({})) }))
vi.mock('~/server/tasks/external-enrichment', () => ({ runExternalEnrichmentTask: vi.fn(async () => ({})) }))
vi.stubGlobal('defineTask', (definition: unknown) => definition)

const KEY = 'enrich_pending_runs'
const OUTCOME = { result: { crawled: 0 }, warning: null } as unknown as Awaited<ReturnType<typeof runEnrich>>
const STARTED = '2026-12-01T00:00:00.000Z'

type Stored = { attempts: number, runs: { id: string, options: Record<string, unknown> }[] }
const stored = () => settings.get(KEY) as Stored

/** A new process: nothing in memory, only what the settings table holds. */
async function boot() {
  vi.resetModules()
  const { runEnrichTask, resumeEnrichRuns } = await import('./enrich')
  const resume = await import('../utils/enrich-resume')
  return { runEnrichTask, resumeEnrichRuns, ...resume }
}

/** Runs that hang until released, as a restart would find them. */
function holdRuns() {
  const releases: (() => void)[] = []
  vi.mocked(runEnrich).mockImplementation(() => new Promise((resolve) => { releases.push(() => resolve(OUTCOME)) }))
  return releases
}

beforeEach(() => {
  settings.clear()
  vi.clearAllMocks()
  vi.mocked(runEnrich).mockResolvedValue(OUTCOME)
})

describe('resuming enrich runs that a restart interrupted', () => {
  it('keeps a run until it ends, also when it fails on its own', async () => {
    const releases = holdRuns()
    const { runEnrichTask } = await boot()

    const run = runEnrichTask({ country: 'de', trigger: 'manual' })
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    expect(stored().runs.map((r) => r.options)).toEqual([{ country: 'de', trigger: 'manual' }])
    releases[0]!()
    await run
    expect(stored().runs).toEqual([])

    vi.mocked(runEnrich).mockRejectedValue(new Error('crawl failed'))
    await expect(runEnrichTask({})).rejects.toThrow('crawl failed')
    expect(stored().runs).toEqual([])
  })

  it('runs every interrupted run again, manual and scheduled, however often', async () => {
    holdRuns()
    const first = await boot()
    void first.runEnrichTask({ country: 'de', force: true, trigger: 'manual' })
    void first.runEnrichTask({})
    await vi.waitFor(() => expect(stored().runs).toHaveLength(2))

    for (let restart = 1; restart <= 12; restart++) {
      vi.mocked(runEnrich).mockClear()
      const releases = holdRuns()
      const next = await boot()
      void next.resumeEnrichRuns()
      await vi.waitFor(() => expect(releases).toHaveLength(1))
      expect(vi.mocked(runEnrich).mock.calls[0]![0]).toMatchObject({ country: 'de', force: true })
    }
  })

  it('tells a forced run what it already covered before the restart', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'a', startedAt: STARTED, options: { country: 'de', force: true, trigger: 'manual' } }] })

    await (await boot()).resumeEnrichRuns()

    expect(vi.mocked(runEnrich).mock.calls[0]![0]).toMatchObject({ doneSince: STARTED })
    expect(stored().runs).toEqual([])
  })

  it('starts the follow-ups of a country run only after it, and resumes the unfinished ones', async () => {
    const { runReprocessTask } = await import('~/server/tasks/reprocess')
    const { runExternalEnrichmentTask } = await import('~/server/tasks/external-enrichment')
    vi.mocked(runReprocessTask).mockReturnValueOnce(new Promise(() => {}))
    const options = { country: 'de', trigger: 'manual' as const, followUps: { runExtraction: true, forceExtraction: true } }

    await (await boot()).runEnrichTask(options)

    await vi.waitFor(() => expect(stored().runs).toMatchObject([{ followUp: 'extraction' }]))
    expect(runReprocessTask).toHaveBeenCalledWith({ country: 'de', force: true, trigger: 'manual', attemptedBefore: undefined }, { queue: true, stored: true })
    expect(runExternalEnrichmentTask).toHaveBeenCalledWith({ country: 'de', trigger: 'manual' }, { queue: true })

    vi.clearAllMocks()
    await (await boot()).resumeEnrichRuns()

    const resumed = await import('~/server/tasks/reprocess')
    expect(resumed.runReprocessTask).toHaveBeenCalledWith({ country: 'de', force: true, trigger: 'manual', attemptedBefore: expect.any(String) }, { queue: true, stored: true })
    expect(runEnrich).not.toHaveBeenCalled()
    expect(stored().runs).toEqual([])
  })

  it('starts no follow-ups after a failed run', async () => {
    const { runReprocessTask } = await import('~/server/tasks/reprocess')
    vi.mocked(runEnrich).mockRejectedValue(new Error('crawl failed'))
    const { runEnrichTask } = await boot()

    await expect(runEnrichTask({ country: 'de', trigger: 'manual', followUps: { runExtraction: true, forceExtraction: false } })).rejects.toThrow('crawl failed')

    expect(runReprocessTask).not.toHaveBeenCalled()
    expect(stored().runs).toEqual([])
  })

  it('resumes in the order requested: a scheduled run stays ahead of later manual ones', async () => {
    settings.set(KEY, { attempts: 0, runs: [
      { id: 'a', startedAt: STARTED, options: {} },
      { id: 'b', startedAt: STARTED, options: { country: 'de', trigger: 'manual' } },
    ] })
    const releases = holdRuns()

    void (await boot()).resumeEnrichRuns()
    await vi.waitFor(() => expect(releases).toHaveLength(1))

    expect(vi.mocked(runEnrich).mock.calls[0]![0]).toEqual({})
  })

  it('stops showing a country once its share of the run is done', async () => {
    const { listRegions } = await import('../crawlers/registry')
    vi.mocked(listRegions).mockReturnValue([{ country: 'de' }, { country: 'it' }] as never)
    const releases: (() => void)[] = []
    let report!: NonNullable<Parameters<typeof runEnrich>[2]>
    vi.mocked(runEnrich).mockImplementation((_options, _signal, progress) => new Promise((resolve) => {
      report = progress!
      releases.push(() => resolve(OUTCOME))
    }))
    const app = await boot()
    const { readCrawlActivity } = await import('../utils/crawl-activity')
    const share = (done: number, total: number) => ({ archivedDone: done, archivedTotal: total })

    const run = app.runEnrichTask({ trigger: 'manual' })
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    // Crawl phase: no work list yet.
    report({ archivedTotal: 0 }, { progressByCountry: { de: share(0, 0), it: share(0, 0) } })
    expect(readCrawlActivity()).toEqual({ de: 'waiting', it: 'waiting' })
    report({ archivedTotal: 3 }, { progressByCountry: { de: share(1, 1), it: share(0, 2) } })
    expect(readCrawlActivity()).toEqual({ it: 'running' })

    releases[0]!()
    await run
    vi.mocked(listRegions).mockReturnValue([])
  })

  it('gives up after twenty boots without progress', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'a', startedAt: STARTED, options: {} }] })
    const app = await boot()

    for (let i = 0; i < 20; i++) await expect(app.planEnrichResume()).resolves.not.toBeNull()

    await expect(app.planEnrichResume()).resolves.toBeNull()
    expect(stored().runs).toEqual([])
  })

  it('waits longer while restarts bring no progress, but at most ten minutes', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'a', startedAt: STARTED, options: {} }] })
    const app = await boot()

    const delays = []
    for (let i = 0; i < 6; i++) delays.push((await app.planEnrichResume())! / 60_000)
    expect(delays).toEqual([1, 2, 4, 8, 10, 10])

    for (let i = 0; i < 50; i++) await app.noteEnrichItemStored()
    await expect(app.planEnrichResume()).resolves.toBe(60_000)
  })

  it('has nothing to plan when no run is pending', async () => {
    await expect((await boot()).planEnrichResume()).resolves.toBeNull()
  })

  it('replaces an interrupted scheduled run with a new one instead of running both', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'old', startedAt: STARTED, options: {} }] })
    const releases = holdRuns()
    const app = await boot()

    void app.runEnrichTask({})
    await vi.waitFor(() => expect(releases).toHaveLength(1))

    await expect(app.takeInterruptedRuns()).resolves.toEqual([])
    expect(stored().runs.map((r) => r.id)).not.toContain('old')
  })

  it('drops an interrupted scheduled run once automatic crawling is off', async () => {
    settings.set(KEY, { attempts: 0, runs: [{ id: 'a', startedAt: STARTED, options: {} }] })
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValue(false)

    await (await boot()).resumeEnrichRuns()

    expect(runEnrich).not.toHaveBeenCalled()
    expect(stored().runs).toEqual([])
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValue(true)
  })

  it('lets a skipped scheduled run hold up no manual run', async () => {
    settings.set(KEY, { attempts: 0, runs: [
      { id: 'a', startedAt: STARTED, options: { country: 'de', trigger: 'manual' } },
      { id: 'b', startedAt: STARTED, options: {} },
      { id: 'c', startedAt: STARTED, options: { country: 'fr', trigger: 'manual' } },
    ] })
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValue(false)
    vi.stubGlobal('useRuntimeConfig', () => ({})) // two lanes
    const releases = holdRuns()

    void (await boot()).resumeEnrichRuns()

    await vi.waitFor(() => expect(releases).toHaveLength(2))
    expect(stored().runs.map((r) => r.id)).toEqual(['a', 'c'])
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValue(true)
  })

  it('does not start a queued cron run once automatic crawling is off', async () => {
    const releases = holdRuns()
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    const app = await boot()

    const manual = app.runEnrichTask({ country: 'de', trigger: 'manual' })
    const scheduled = app.runEnrichTask({})
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    releases[0]!()

    await expect(scheduled).resolves.toStrictEqual({})
    await manual
    expect(runEnrich).toHaveBeenCalledTimes(1)
    expect(stored().runs).toEqual([])
  })
})
