import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isAutomaticCrawlingEnabled } from '../utils/automatic-task-gate'
import { recordTaskRunStart } from '../utils/task-runs'
import { runEnrich } from '../utils/tasks/enrich-worker'

const settings = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../utils/db', () => ({ getPool: vi.fn(() => ({})) }))
vi.mock('../utils/app-settings-store', () => ({
  readSetting: vi.fn(async (_db: unknown, key: string) => settings.has(key) ? { value: settings.get(key) } : undefined),
  writeSetting: vi.fn(async (_db: unknown, key: string, value: unknown) => { settings.set(key, value) }),
}))
vi.mock('../utils/tasks/enrich-worker', () => ({ runEnrich: vi.fn() }))
vi.mock('../utils/task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunEnd: vi.fn() }))
vi.mock('../utils/automatic-task-gate', () => ({ isAutomaticCrawlingEnabled: vi.fn(async () => true) }))
vi.stubGlobal('defineTask', (definition: unknown) => definition)

const { runEnrichTask } = await import('./enrich')

const MARKER = 'enrich_unfinished_run'
const OUTCOME = { result: { crawled: 0 }, warning: null } as unknown as Awaited<ReturnType<typeof runEnrich>>

/** Records the marker as a restart in the middle of the run would leave it. */
function captureMarkerDuringRun(): () => unknown {
  let during: unknown
  vi.mocked(runEnrich).mockImplementation(async () => {
    during = settings.get(MARKER)
    return OUTCOME
  })
  return () => during
}

beforeEach(() => {
  settings.clear()
  vi.clearAllMocks()
  vi.mocked(runEnrich).mockResolvedValue(OUTCOME)
})

describe('resuming an enrich run that a restart interrupted', () => {
  it('marks an automatic run while it is active and clears the marker at its end', async () => {
    const markerDuringRun = captureMarkerDuringRun()

    await runEnrichTask({})

    expect(markerDuringRun()).toEqual({ resumes: 0, total: 0 })
    expect(settings.get(MARKER)).toEqual({})
  })

  it('starts counting again once a resumed run has survived for a while', async () => {
    vi.useFakeTimers()
    try {
      settings.set(MARKER, { resumes: 1 })
      let release!: () => void
      vi.mocked(runEnrich).mockImplementation(() => new Promise((resolve) => { release = () => resolve(OUTCOME) }))

      const run = runEnrichTask({ resumeInterrupted: true })
      await vi.advanceTimersByTimeAsync(29 * 60_000)
      expect(settings.get(MARKER)).toEqual({ resumes: 2, total: 2 })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(settings.get(MARKER)).toEqual({ resumes: 0, total: 2 })

      release()
      await run
      await vi.advanceTimersByTimeAsync(60 * 60_000)
      expect(settings.get(MARKER)).toEqual({})
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not start a queued cron run once automatic crawling is off', async () => {
    let release!: () => void
    vi.mocked(runEnrich).mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(OUTCOME) }))
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValueOnce(true).mockResolvedValueOnce(false)

    const manual = runEnrichTask({ country: 'de', trigger: 'manual' })
    const scheduled = runEnrichTask({})
    await vi.waitFor(() => expect(runEnrich).toHaveBeenCalledTimes(1))
    release()

    await expect(scheduled).resolves.toStrictEqual({})
    await manual
    expect(runEnrich).toHaveBeenCalledTimes(1)
    expect(settings.get(MARKER)).toEqual({})
  })

  it('marks a cron run while it still waits, so that a restart does not lose it', async () => {
    let release!: () => void
    vi.mocked(runEnrich).mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(OUTCOME) }))

    const manual = runEnrichTask({ country: 'de', trigger: 'manual' })
    const scheduled = runEnrichTask({})
    await vi.waitFor(() => expect(settings.get(MARKER)).toEqual({ resumes: 0, total: 0 }))

    release()
    await Promise.all([manual, scheduled])
    expect(settings.get(MARKER)).toEqual({})
  })

  it('clears the marker when the run fails on its own', async () => {
    vi.mocked(runEnrich).mockRejectedValue(new Error('crawl failed'))

    await expect(runEnrichTask({})).rejects.toThrow('crawl failed')

    expect(settings.get(MARKER)).toEqual({})
  })

  it('runs again when a marker outlived its process, counting the attempt', async () => {
    settings.set(MARKER, { resumes: 1 })
    const markerDuringRun = captureMarkerDuringRun()

    await runEnrichTask({ resumeInterrupted: true })

    expect(runEnrich).toHaveBeenCalledTimes(1)
    expect(markerDuringRun()).toEqual({ resumes: 2, total: 2 })
  })

  it.each([
    ['no run was interrupted', undefined],
    ['the last run ended', {}],
    ['the run was already resumed twice', { resumes: 2 }],
    ['the run keeps dying late', { resumes: 0, total: 8 }],
  ])('does not run when %s', async (_case, marker) => {
    if (marker) settings.set(MARKER, marker)

    await expect(runEnrichTask({ resumeInterrupted: true })).resolves.toStrictEqual({})

    expect(runEnrich).not.toHaveBeenCalled()
    expect(recordTaskRunStart).not.toHaveBeenCalled()
  })

  it('waits behind a manual run, which leaves the marker alone', async () => {
    settings.set(MARKER, { resumes: 0 })
    let release!: () => void
    const blocked = new Promise<void>((resolve) => { release = resolve })
    vi.mocked(runEnrich).mockImplementationOnce(async () => {
      await blocked
      return OUTCOME
    })

    const manual = runEnrichTask({ country: 'de', trigger: 'manual' })
    const resumed = runEnrichTask({ resumeInterrupted: true })
    await vi.waitFor(() => expect(runEnrich).toHaveBeenCalledTimes(1))
    expect(settings.get(MARKER)).toEqual({ resumes: 0 })

    release()
    await Promise.all([manual, resumed])
    expect(runEnrich).toHaveBeenCalledTimes(2)
  })

  it('does not run when automatic crawling was switched off while it waited', async () => {
    settings.set(MARKER, { resumes: 0 })
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValueOnce(true).mockResolvedValueOnce(false)

    await expect(runEnrichTask({ resumeInterrupted: true })).resolves.toStrictEqual({})

    expect(runEnrich).not.toHaveBeenCalled()
    expect(settings.get(MARKER)).toEqual({ resumes: 0 })
  })
})
