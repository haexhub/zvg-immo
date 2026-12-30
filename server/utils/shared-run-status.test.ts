import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSharedRunStatus } from './shared-run-status'
import { recordTaskRunEnd, recordTaskRunProgress, recordTaskRunStart } from './task-runs'

vi.mock('./task-runs', () => ({ recordTaskRunStart: vi.fn(), recordTaskRunProgress: vi.fn(), recordTaskRunEnd: vi.fn() }))

const progress = (done: number, total: number) => ({ regionsDone: 1, regionsTotal: 1, archivedDone: done, archivedTotal: total })

const startEnrichRun = createSharedRunStatus('enrich')

describe('createSharedRunStatus', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps one status for two runs until the last one ends', async () => {
    const it_ = await startEnrichRun()
    const gr = await startEnrichRun()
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
    const it_ = await startEnrichRun()
    const gr = await startEnrichRun()
    it_.progress(progress(10, 10), { progressByCountry: {} })
    await it_.end({ result: {} })
    gr.progress(progress(0, 0), { progressByCountry: {} })
    expect(recordTaskRunProgress).toHaveBeenLastCalledWith('enrich', progress(0, 0), { progressByCountry: {} })
    await gr.end({ result: {} })
  })

  it('reports the failure of either run and starts afresh afterwards', async () => {
    const first = await startEnrichRun()
    const second = await startEnrichRun()
    await first.end({ error: 'boom' })
    await second.end({ result: { archived: 1 }, warning: 'w' })
    expect(recordTaskRunEnd).toHaveBeenCalledWith('enrich', { error: 'boom', result: { archived: 1 }, warning: 'w' })

    const next = await startEnrichRun()
    await next.end({ result: { archived: 4 } })
    expect(recordTaskRunStart).toHaveBeenCalledTimes(2)
    expect(recordTaskRunEnd).toHaveBeenLastCalledWith('enrich', { result: { archived: 4 }, warning: undefined })
  })

  it('keeps the tasks apart and passes on the LLM errors of either run', async () => {
    const start = createSharedRunStatus('reprocess')
    const enrich = await startEnrichRun()
    const it_ = await start()
    const gr = await start()
    gr.progress({ processed: 1 }, { progressByCountry: {}, lastLlmError: 'gr: 403' })
    expect(recordTaskRunProgress).toHaveBeenLastCalledWith('reprocess', { processed: 1 }, { progressByCountry: {}, lastLlmError: 'gr: 403' })
    await it_.end({ result: { processed: 1 }, llmError: 'it: 500' })
    await gr.end({ result: { processed: 2 } })
    expect(recordTaskRunEnd).toHaveBeenCalledWith('reprocess', { result: { processed: 3 }, warning: undefined, llmError: 'it: 500' })
    await enrich.end({ result: {} })
  })

  it('does not report a superseded run as a failure next to other runs', async () => {
    const old = await startEnrichRun()
    const other = await startEnrichRun()
    await old.end({ error: 'ersetzt', superseded: true })
    await other.end({ result: { archived: 1 } })
    expect(recordTaskRunEnd).toHaveBeenCalledWith('enrich', { result: { archived: 1 }, warning: undefined })
  })
})
