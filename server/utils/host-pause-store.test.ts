import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { createHostLimiter } from './host-limiter'
import { persistHostPauses } from './host-pause-store'
import { readSetting, writeSetting } from './app-settings-store'

vi.mock('./app-settings-store', () => ({ readSetting: vi.fn(), writeSetting: vi.fn() }))

const db = {} as Pool
const stored = () => ({ value: { 'kip.net': { until: Date.now() + 60_000, strikes: 4, forbiddenStrikes: 0 } } })

describe('persistHostPauses', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('loads the stored pauses and saves new ones next to them', async () => {
    vi.mocked(readSetting).mockResolvedValue(stored())
    const limiter = createHostLimiter({})
    await persistHostPauses(limiter, db)
    expect(limiter.pausedUntil('kip.net')).toBeGreaterThan(Date.now())

    limiter.notePause('alo.bg/detail', 60_000)
    await vi.waitFor(() => expect(writeSetting).toHaveBeenCalled())
    expect(Object.keys(vi.mocked(writeSetting).mock.calls[0]![2] as object)).toEqual(['kip.net', 'alo.bg/detail'])
  })

  it('keeps trying to load while the database is not reachable', async () => {
    vi.useFakeTimers()
    vi.mocked(readSetting).mockRejectedValueOnce(new Error('db down')).mockResolvedValue(stored())
    const limiter = createHostLimiter({})
    await persistHostPauses(limiter, db)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(limiter.pausedUntil('kip.net')).toBeGreaterThan(Date.now())
    vi.useRealTimers()
  })

  it('writes a pause again after a failed write', async () => {
    vi.useFakeTimers()
    vi.mocked(readSetting).mockResolvedValue(undefined)
    vi.mocked(writeSetting).mockRejectedValueOnce(new Error('db down')).mockResolvedValue()
    const limiter = createHostLimiter({})
    await persistHostPauses(limiter, db)
    limiter.notePause('alo.bg/detail', 60_000)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(writeSetting).toHaveBeenCalledTimes(2)
    expect(vi.mocked(writeSetting).mock.calls[1]![2]).toHaveProperty(['alo.bg/detail'])
    vi.useRealTimers()
  })

  it('does not overwrite the stored pauses before it could load them', async () => {
    vi.mocked(readSetting).mockRejectedValueOnce(new Error('db down')).mockResolvedValue(stored())
    const limiter = createHostLimiter({})
    await persistHostPauses(limiter, db)
    expect(writeSetting).not.toHaveBeenCalled()

    limiter.notePause('alo.bg/detail', 60_000)
    await vi.waitFor(() => expect(writeSetting).toHaveBeenCalled())
    expect(vi.mocked(writeSetting).mock.calls[0]![2]).toHaveProperty(['kip.net'])
  })
})
