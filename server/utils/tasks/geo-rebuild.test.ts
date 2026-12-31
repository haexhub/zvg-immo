import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const active = vi.hoisted(() => new Set<string>())
vi.mock('../exclusive-task', () => ({ isTaskActive: (task: string) => active.has(task) }))
const store = vi.hoisted(() => ({ newest: null as number | null, covered: 0, importing: false }))
vi.mock('../geo-build-progress', () => ({
  newestOsmImport: async () => store.newest,
  readCoveredOsmImport: async () => store.covered,
  osmImportRunning: async () => store.importing,
}))

let startGeoRebuild: typeof import('./geo-rebuild').startGeoRebuild
let rebuildAfterOsmImport: typeof import('./geo-rebuild').rebuildAfterOsmImport
const runTask = vi.fn()

beforeEach(async () => {
  vi.resetModules()
  ;({ startGeoRebuild, rebuildAfterOsmImport } = await import('./geo-rebuild'))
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

describe('rebuildAfterOsmImport', () => {
  const now = Date.parse('2026-12-31T12:00:00Z')
  const hours = (n: number) => now - n * 60 * 60 * 1000
  const check = () => rebuildAfterOsmImport({} as never, now)

  beforeEach(() => Object.assign(store, { newest: hours(3), covered: hours(20), importing: false }))

  it('builds for an import no build has covered', async () => {
    expect(await check()).toBe(true)
    expect(runTask).toHaveBeenCalledWith('build-geo-features')
  })

  it.each([
    ['a build covered the import already', { covered: hours(3) }],
    ['the last country arrived just now', { newest: hours(1) }],
    ['a country is still loading', { importing: true }],
    ['there is no OSM data', { newest: null }],
  ])('does nothing while %s', async (_case, state) => {
    Object.assign(store, state)
    expect(await check()).toBe(false)
    expect(runTask).not.toHaveBeenCalled()
  })
})
