import { describe, expect, it, vi } from 'vitest'
import { runReprocess } from './reprocess-run'
import { runReprocessTask } from './reprocess-task'

vi.mock('./reprocess-run', () => ({ runReprocess: vi.fn() }))
vi.mock('~/server/utils/task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunEnd: vi.fn() }))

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
})
