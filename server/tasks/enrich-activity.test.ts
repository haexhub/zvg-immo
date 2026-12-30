import { describe, expect, it, vi } from 'vitest'
import { runEnrich } from '../utils/tasks/enrich-worker'
import { readCrawlActivity } from '../utils/crawl-activity'

vi.mock('../utils/tasks/enrich-worker', () => ({ runEnrich: vi.fn() }))
vi.mock('../utils/enrich-resume', () => ({ markEnrichRunEnded: vi.fn(), markEnrichRunStarted: vi.fn(), nextEnrichResume: vi.fn(async () => null) }))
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
    expect(readCrawlActivity()).toEqual({ fr: 'running', gr: 'queued' })

    fail(new Error('boom'))
    await expect(first).rejects.toThrow('boom')
    await second
    expect(readCrawlActivity()).toEqual({})
  })
})

describe('boot resume', () => {
  it('lists no country while it waits to check what there is to resume', async () => {
    const { listRegions } = await import('../crawlers/registry')
    vi.mocked(listRegions).mockReturnValue([{ country: 'de' }] as never)
    const { runEnrichTask } = await import('./enrich')
    let finish!: () => void
    vi.mocked(runEnrich).mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ result: {} } as never) }))

    const first = runEnrichTask({ country: 'fr', trigger: 'manual' })
    const resume = runEnrichTask({ resumeInterrupted: true })
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(readCrawlActivity()).toEqual({ fr: 'running' })

    finish()
    await Promise.all([first, resume])
  })
})
