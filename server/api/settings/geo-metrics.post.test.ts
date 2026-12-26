import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const startGeoRebuild = vi.hoisted(() => vi.fn())
vi.mock('~/server/utils/tasks/geo-rebuild', () => ({ startGeoRebuild }))

beforeEach(() => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.clearAllMocks()
})

describe('/api/settings/geo-metrics POST', () => {
  it.each([true, false])('reports whether a rebuild was started (%s)', async (started) => {
    startGeoRebuild.mockReturnValue(started)
    const handler = (await import('./geo-metrics.post')).default as unknown as () => unknown
    expect(handler()).toEqual({ started })
  })
})
