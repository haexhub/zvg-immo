import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const active = vi.hoisted(() => new Set<string>())
vi.mock('../exclusive-task', () => ({ isTaskActive: (task: string) => active.has(task) }))

let startGeoRebuild: typeof import('./geo-rebuild').startGeoRebuild
const runTask = vi.fn()

beforeEach(async () => {
  vi.resetModules()
  ;({ startGeoRebuild } = await import('./geo-rebuild'))
  active.clear()
  runTask.mockReset().mockResolvedValue({ result: {} })
  vi.stubGlobal('runTask', runTask)
})

afterEach(() => vi.unstubAllGlobals())

describe('startGeoRebuild', () => {
  it('measures the auctions only once the build is through', async () => {
    let finishBuild!: () => void
    runTask.mockImplementationOnce(() => new Promise((resolve) => { finishBuild = () => resolve({}) }))

    expect(startGeoRebuild()).toBe(true)
    // No task has registered as active yet.
    expect(startGeoRebuild()).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(runTask.mock.calls).toEqual([['build-geo-features']])

    finishBuild()
    await vi.waitFor(() => expect(runTask).toHaveBeenLastCalledWith('build-auction-geo-metrics'))
    await vi.waitFor(() => expect(startGeoRebuild()).toBe(true))
  })

  it.each(['build-geo-features', 'build-auction-geo-metrics'])('leaves a running %s alone', (task) => {
    active.add(task)
    expect(startGeoRebuild()).toBe(false)
    expect(runTask).not.toHaveBeenCalled()
  })

  it('only continues an interrupted build when resuming', () => {
    startGeoRebuild({ resume: true })
    expect(runTask).toHaveBeenCalledWith('build-geo-features', { payload: { resume: true } })
  })

  it('logs a failed build and does not measure against it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    runTask.mockRejectedValueOnce(new Error('boom'))
    startGeoRebuild()
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith('[geo-rebuild] failed:', 'boom'))
    expect(runTask).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})
