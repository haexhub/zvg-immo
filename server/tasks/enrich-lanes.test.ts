import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runEnrich } from '../utils/tasks/enrich-worker'

vi.mock('../utils/tasks/enrich-worker', () => ({ runEnrich: vi.fn() }))
vi.mock('~/server/utils/tasks/enrich-lanes', () => ({ resolveEnrichLanes: vi.fn(async () => 2) }))
vi.mock('~/server/utils/task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunEnd: vi.fn(), recordTaskRunProgress: vi.fn() }))
vi.mock('~/server/utils/db', () => ({ getPool: vi.fn(() => null) }))
vi.mock('../crawlers/registry', () => ({
  ensureEnabledCountriesLoaded: vi.fn(),
  listRegions: vi.fn(() => [{ country: 'it' }, { country: 'gr' }]),
  platforms: [],
}))
vi.stubGlobal('defineTask', (task: unknown) => task)
const { runEnrichTask } = await import('./enrich')

describe('enrich lanes', () => {
  const finish = new Map<string, () => void>()
  beforeEach(() => {
    vi.mocked(runEnrich).mockImplementation(async (options) => {
      await new Promise<void>((resolve) => finish.set(options!.country!, resolve))
      return { result: { crawled: 1 }, warning: undefined } as never
    })
  })

  it('runs two countries at once and one country only once', async () => {
    const runs = ['it', 'gr', 'it'].map((country) => runEnrichTask({ country, trigger: 'manual' }))
    await vi.waitFor(() => expect(runEnrich).toHaveBeenCalledTimes(2))
    expect([...finish.keys()]).toEqual(['it', 'gr'])

    finish.get('it')!()
    await vi.waitFor(() => expect(runEnrich).toHaveBeenCalledTimes(3))
    finish.get('gr')!()
    finish.get('it')!()
    await Promise.all(runs)
  })

  it('does not block a lane for a boot resume with nothing to resume', async () => {
    finish.clear()
    const first = runEnrichTask({ country: 'it', trigger: 'manual' })
    const resume = runEnrichTask({ resumeInterrupted: true })
    // The resume reads the automation switch first; the click comes after that.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const second = runEnrichTask({ country: 'gr', trigger: 'manual' })
    await vi.waitFor(() => expect([...finish.keys()]).toEqual(['it', 'gr']))
    finish.get('it')!()
    finish.get('gr')!()
    await Promise.all([first, resume, second])
  })
})
