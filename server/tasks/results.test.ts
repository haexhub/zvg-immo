import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../utils/tasks/results-run', () => ({ runResults: vi.fn(async () => ({ result: {} })) }))
vi.mock('../utils/automatic-task-gate', () => ({ isAutomaticCrawlingEnabled: vi.fn() }))

vi.stubGlobal('defineTask', (task: unknown) => task)

const { runResults } = await import('../utils/tasks/results-run')
const { isAutomaticCrawlingEnabled } = await import('../utils/automatic-task-gate')
const task = (await import('./results')).default as unknown as { run: () => Promise<unknown> }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('results task', () => {
  it('asks no portal while automatic crawling is off', async () => {
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValue(false)
    await task.run()
    expect(runResults).not.toHaveBeenCalled()
  })

  it('runs while automatic crawling is on', async () => {
    vi.mocked(isAutomaticCrawlingEnabled).mockResolvedValue(true)
    await task.run()
    expect(runResults).toHaveBeenCalledOnce()
  })
})
