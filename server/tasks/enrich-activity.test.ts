import { describe, expect, it, vi } from 'vitest'
import { runEnrich } from '../utils/tasks/enrich-worker'
import { readCrawlActivity } from '../utils/crawl-activity'

vi.mock('../utils/tasks/enrich-worker', () => ({ runEnrich: vi.fn() }))
vi.mock('../utils/enrich-resume', () => ({
  addPendingRun: vi.fn(async () => ({ id: 'run' })),
  removePendingRun: vi.fn(),
  noteEnrichProgress: vi.fn(),
  takeInterruptedRuns: vi.fn(async () => []),
}))
vi.mock('../utils/automatic-task-gate', () => ({ isAutomaticCrawlingEnabled: vi.fn(async () => true) }))
vi.mock('../utils/task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunEnd: vi.fn() }))
vi.mock('../crawlers/registry', () => ({
  ensureEnabledCountriesLoaded: vi.fn(async () => []),
  listRegions: vi.fn(() => []),
  platforms: [],
}))
vi.stubGlobal('defineTask', (def: unknown) => def)

describe('runEnrichTask crawl activity', () => {
  it('shows a waiting run as queued and clears it, also after a failure', async () => {
    const { runEnrichTask } = await import('./enrich')
    let fail!: (err: Error) => void
    vi.mocked(runEnrich)
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
      .mockResolvedValueOnce({ result: {} } as never)

    const first = runEnrichTask({ country: 'fr', trigger: 'manual' })
    const second = runEnrichTask({ country: 'gr', trigger: 'manual' })
    await vi.waitFor(() => expect(runEnrich).toHaveBeenCalledTimes(1))
    expect(readCrawlActivity()).toEqual({ fr: 'waiting', gr: 'queued' })

    fail(new Error('boom'))
    await expect(first).rejects.toThrow('boom')
    await second
    expect(readCrawlActivity()).toEqual({})
  })
})
