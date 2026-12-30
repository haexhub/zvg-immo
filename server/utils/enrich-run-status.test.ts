import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startEnrichRunStatus } from './enrich-run-status'
import { recordTaskRunEnd, recordTaskRunProgress, recordTaskRunStart } from './task-runs'

vi.mock('./task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunProgress: vi.fn(), recordTaskRunEnd: vi.fn() }))

const progress = (done: number, total: number) => ({ regionsDone: 1, regionsTotal: 1, archivedDone: done, archivedTotal: total })

describe('startEnrichRunStatus', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps one status for two runs until the last one ends', async () => {
    const it_ = await startEnrichRunStatus()
    const gr = await startEnrichRunStatus()
    expect(recordTaskRunStart).toHaveBeenCalledTimes(1)

    it_.progress(progress(2, 10), { progressByCountry: { it: progress(2, 10) } })
    gr.progress(progress(1, 5), { progressByCountry: { gr: progress(1, 5) } })
    expect(recordTaskRunProgress).toHaveBeenLastCalledWith(
      'enrich',
      { regionsDone: 2, regionsTotal: 2, archivedDone: 3, archivedTotal: 15 },
      { progressByCountry: { it: progress(2, 10), gr: progress(1, 5) } },
    )

    await it_.end({ result: { archived: 2, durationMs: 100 }, warning: 'w1' })
    expect(recordTaskRunEnd).not.toHaveBeenCalled()
    await gr.end({ result: { archived: 1, durationMs: 40 }, warning: 'w2' })
    expect(recordTaskRunEnd).toHaveBeenCalledWith('enrich', { result: { archived: 3, durationMs: 100 }, warning: 'w1; w2' })
  })

  it('leaves a finished run out of the progress', async () => {
    const it_ = await startEnrichRunStatus()
    const gr = await startEnrichRunStatus()
    it_.progress(progress(10, 10), { progressByCountry: {} })
    await it_.end({ result: {} })
    gr.progress(progress(0, 0), { progressByCountry: {} })
    expect(recordTaskRunProgress).toHaveBeenLastCalledWith('enrich', progress(0, 0), { progressByCountry: {} })
    await gr.end({ result: {} })
  })

  it('reports the failure of either run and starts afresh afterwards', async () => {
    const first = await startEnrichRunStatus()
    const second = await startEnrichRunStatus()
    await first.end({ error: 'boom' })
    await second.end({ result: { archived: 1 }, warning: 'w' })
    expect(recordTaskRunEnd).toHaveBeenCalledWith('enrich', { error: 'boom', result: { archived: 1 }, warning: 'w' })

    const next = await startEnrichRunStatus()
    await next.end({ result: { archived: 4 } })
    expect(recordTaskRunStart).toHaveBeenCalledTimes(2)
    expect(recordTaskRunEnd).toHaveBeenLastCalledWith('enrich', { result: { archived: 4 }, warning: undefined })
  })
})
