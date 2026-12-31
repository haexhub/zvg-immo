import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const active = vi.hoisted(() => new Set<string>())
vi.mock('../exclusive-task', () => ({ isTaskActive: (task: string) => active.has(task) }))
const store = vi.hoisted(() => ({ lastImport: '', setting: undefined as string | undefined }))
vi.mock('../geo-build-progress', () => ({
  osmImportedSince: async (_db: unknown, since: string) => Date.parse(store.lastImport) > Date.parse(since),
}))
vi.mock('../app-settings-store', () => ({
  readSetting: async () => (store.setting ? { value: store.setting } : undefined),
  writeSetting: async (_db: unknown, _key: string, value: string) => { store.setting = value },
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
  const check = () => rebuildAfterOsmImport({} as never, now)

  beforeEach(() => {
    store.lastImport = '2026-12-31T09:00:00Z'
    store.setting = undefined
  })

  it('builds once for an import', async () => {
    expect(await check()).toBe(true)
    expect(runTask).toHaveBeenCalledWith('build-geo-features')
    await vi.waitFor(() => expect(runTask).toHaveBeenCalledWith('build-auction-geo-metrics'))

    expect(await check()).toBe(false)
    expect(runTask).toHaveBeenCalledTimes(2)
  })

  it('waits while countries are still being imported', async () => {
    store.lastImport = '2026-12-31T11:00:00Z'
    expect(await check()).toBe(false)
    expect(runTask).not.toHaveBeenCalled()
    expect(store.setting).toBeUndefined()
  })

  it('tries again later when a build is in the way', async () => {
    active.add('build-geo-features')
    expect(await check()).toBe(false)
    expect(store.setting).toBeUndefined()
  })
})
