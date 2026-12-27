import { afterEach, describe, expect, it, vi } from 'vitest'

const startGeoRebuild = vi.hoisted(() => vi.fn(() => true))
vi.mock('../utils/tasks/geo-rebuild', () => ({ startGeoRebuild }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
  vi.clearAllMocks()
})

async function boot(skip: string): Promise<void> {
  vi.useFakeTimers()
  vi.stubEnv('ZVG_SKIP_BOOT_TASKS', skip)
  vi.stubGlobal('defineNitroPlugin', (plugin: () => void) => plugin())
  await import('./geo-rebuild-bootstrap')
}

describe('geo rebuild bootstrap', () => {
  it('resumes once the process has stayed up for five minutes', async () => {
    await boot('')
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 - 1)
    expect(startGeoRebuild).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(startGeoRebuild).toHaveBeenCalledWith({ resume: true })
  })

  it('tries again while another run is in the way, then stops', async () => {
    startGeoRebuild.mockReturnValueOnce(false)
    await boot('')
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    expect(startGeoRebuild).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000)
    expect(startGeoRebuild).toHaveBeenCalledTimes(2)
  })

  it('stays off when boot tasks are disabled', async () => {
    await boot('1')
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    expect(startGeoRebuild).not.toHaveBeenCalled()
  })
})
