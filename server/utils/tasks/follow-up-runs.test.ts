import { describe, expect, it, vi } from 'vitest'
import { runReprocess } from './reprocess-run'
import { runReprocessTask } from './reprocess-task'

vi.mock('./reprocess-run', () => ({ runReprocess: vi.fn() }))
vi.mock('~/server/utils/task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunEnd: vi.fn() }))
const lanes = vi.hoisted(() => ({ limit: 1 }))
// A value of its own: the reprocess queue must not follow the enrich lanes.
vi.mock('./enrich-lanes', () => ({ resolveEnrichLanes: async () => 1 }))
vi.mock('./reprocess-lanes', () => ({ resolveReprocessLanes: async () => lanes.limit }))

describe('follow-up reprocess runs', () => {
  it('lets the follow-up of a second country wait instead of aborting the first', async () => {
    let finishFirst!: () => void
    const signals: AbortSignal[] = []
    vi.mocked(runReprocess).mockImplementation(async (options, signal) => {
      signals.push(signal!)
      if (options?.country === 'it') await new Promise<void>((resolve) => { finishFirst = resolve })
      return {} as never
    })

    const first = runReprocessTask({ country: 'it', trigger: 'manual' }, { queue: true })
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    const second = runReprocessTask({ country: 'gr', trigger: 'manual' }, { queue: true })
    expect(signals[0]!.aborted).toBe(false)
    expect(runReprocess).toHaveBeenCalledTimes(1)
    finishFirst()

    await Promise.all([first, second])
    expect(runReprocess).toHaveBeenCalledTimes(2)
  })

  it('runs two countries at once when a second lane is allowed', async () => {
    lanes.limit = 2
    vi.mocked(runReprocess).mockReset()
    const release: Array<() => void> = []
    vi.mocked(runReprocess).mockImplementation(async () => {
      await new Promise<void>((resolve) => release.push(resolve))
      return {} as never
    })

    const first = runReprocessTask({ country: 'it', trigger: 'manual' }, { queue: true })
    const second = runReprocessTask({ country: 'gr', trigger: 'manual' })
    await vi.waitFor(() => expect(runReprocess).toHaveBeenCalledTimes(2))
    release.forEach((done) => done())
    await Promise.all([first, second])
    lanes.limit = 1
  })
})
