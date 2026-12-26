import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('~/server/utils/llm-batch-jobs', () => ({
  listPendingLlmBatchJobs: vi.fn(),
  listRecentLlmBatchJobs: vi.fn(),
  getAllLlmBatchCapabilities: vi.fn(),
}))
vi.mock('~/server/utils/auction-record', () => {
  const readAuctionRecords = vi.fn()
  return {
    readAuctionRecords,
    // The code streams records; serve the stream from the array each test stubs.
    iterateAuctionRecords: (...args: unknown[]) => (async function* () { yield* (await readAuctionRecords(...args)) ?? [] })(),
  }
})
vi.mock('~/server/utils/auction-fetch-state', () => ({ readAuctionFetchStates: vi.fn(async () => new Map()) }))
vi.mock('~/server/utils/extract/gemini-batch', () => ({ isGeminiBatchTierPaid: vi.fn() }))
vi.mock('~/server/utils/task-runs', () => ({ getTaskRunStatus: vi.fn() }))

const IDLE_REPROCESS_STATUS = {
  status: 'idle' as const,
  startedAt: null,
  finishedAt: null,
  lastResult: null,
  lastError: null,
  lastWarning: null,
  lastLlmError: null,
  progress: null,
  progressByCountry: null,
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.clearAllMocks()
})

describe('/api/settings/llm-batch-jobs limits', () => {
  it('caps the detailed jobs list without undercounting totalJobs/totalRequests', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    const { listPendingLlmBatchJobs, listRecentLlmBatchJobs, getAllLlmBatchCapabilities } =
      await import('~/server/utils/llm-batch-jobs')
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { isGeminiBatchTierPaid } = await import('~/server/utils/extract/gemini-batch')
    const { getTaskRunStatus } = await import('~/server/utils/task-runs')
    const manyPendingJobs = Array.from({ length: 60 }, (_, i) => ({
      jobName: `openrouter_batch_${i}`,
      source: 'reprocess' as const,
      status: 'pending' as const,
      itemCount: 1,
      customIdMap: {},
      submittedAt: '2026-08-08T18:00:00.000Z',
      checkedAt: null,
      updatedAt: '2026-08-08T18:00:00.000Z',
      errorMessage: null,
      provider: null,
      model: null,
      profileId: null,
    }))
    vi.mocked(listPendingLlmBatchJobs).mockResolvedValue(manyPendingJobs)
    vi.mocked(listRecentLlmBatchJobs).mockResolvedValue([])
    vi.mocked(getAllLlmBatchCapabilities).mockResolvedValue({})
    vi.mocked(readAuctionRecords).mockResolvedValue([])
    vi.mocked(isGeminiBatchTierPaid).mockReturnValue(true)
    vi.mocked(getTaskRunStatus).mockResolvedValue(IDLE_REPROCESS_STATUS)

    const handler = (await import('./llm-batch-jobs.get')).default as () => Promise<unknown>
    const result = (await handler()) as { totalJobs: number; totalRequests: number; jobs: unknown[] }

    expect(result.totalJobs).toBe(60)
    expect(result.totalRequests).toBe(60)
    expect(result.jobs).toHaveLength(50)
  })

  it('caps a single job\'s requestKeys without undercounting its pendingCount', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    const { listPendingLlmBatchJobs, listRecentLlmBatchJobs, getAllLlmBatchCapabilities } =
      await import('~/server/utils/llm-batch-jobs')
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { isGeminiBatchTierPaid } = await import('~/server/utils/extract/gemini-batch')
    const { getTaskRunStatus } = await import('~/server/utils/task-runs')
    const customIdMap = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [`request_${i}`, `zvg-portal:${i}`]),
    )
    const job = {
      jobName: 'msgbatch_huge',
      source: 'reprocess' as const,
      status: 'pending' as const,
      itemCount: 500,
      customIdMap,
      submittedAt: '2026-08-08T18:00:00.000Z',
      checkedAt: null,
      updatedAt: '2026-08-08T18:00:00.000Z',
      errorMessage: null,
      provider: null,
      model: null,
      profileId: null,
    }
    vi.mocked(listPendingLlmBatchJobs).mockResolvedValue([job])
    vi.mocked(listRecentLlmBatchJobs).mockResolvedValue([job])
    vi.mocked(getAllLlmBatchCapabilities).mockResolvedValue({})
    vi.mocked(readAuctionRecords).mockResolvedValue([])
    vi.mocked(isGeminiBatchTierPaid).mockReturnValue(true)
    vi.mocked(getTaskRunStatus).mockResolvedValue(IDLE_REPROCESS_STATUS)

    const handler = (await import('./llm-batch-jobs.get')).default as () => Promise<unknown>
    const result = (await handler()) as {
      jobs: Array<{ pendingCount: number; requestKeys: string[] }>
      recentJobs: Array<{ pendingCount: number; requestKeys: string[] }>
    }

    expect(result.jobs[0]?.pendingCount).toBe(500)
    expect(result.jobs[0]?.requestKeys).toHaveLength(200)
    expect(result.recentJobs[0]?.pendingCount).toBe(500)
    expect(result.recentJobs[0]?.requestKeys).toHaveLength(200)
  })
})
