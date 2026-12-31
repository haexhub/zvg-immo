import { afterEach, describe, expect, it, vi } from 'vitest'

import { OSM_IMPORT_CATALOG } from '../utils/osm-import-catalog'

const mocks = vi.hoisted(() => ({
  untilMigrated: vi.fn(),
  getPool: vi.fn(),
  writeSetting: vi.fn(async () => {}),
}))

vi.mock('../utils/exclusive-task', () => ({ untilMigrated: mocks.untilMigrated }))
vi.mock('../utils/db', () => ({ getPool: mocks.getPool }))
vi.mock('../utils/app-settings-store', () => ({ writeSetting: mocks.writeSetting }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

async function boot(): Promise<void> {
  vi.stubGlobal('defineNitroPlugin', (plugin: () => void) => plugin())
  await import('./osm-import-catalog-bootstrap')
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('OSM import catalog bootstrap', () => {
  it('publishes the catalog for the host job once the database is migrated', async () => {
    let migrated!: () => void
    mocks.untilMigrated.mockReturnValue(new Promise<void>((resolve) => { migrated = resolve }))
    const pool = {}
    mocks.getPool.mockReturnValue(pool)

    await boot()
    expect(mocks.writeSetting).not.toHaveBeenCalled()

    migrated()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mocks.writeSetting).toHaveBeenCalledWith(pool, 'osm_import_catalog', OSM_IMPORT_CATALOG)
  })

  it('does nothing without a database', async () => {
    mocks.untilMigrated.mockResolvedValue(undefined)
    mocks.getPool.mockReturnValue(null)
    await boot()
    expect(mocks.writeSetting).not.toHaveBeenCalled()
  })

  it('logs a failed write instead of crashing the start', async () => {
    mocks.untilMigrated.mockResolvedValue(undefined)
    mocks.getPool.mockReturnValue({})
    mocks.writeSetting.mockRejectedValueOnce(new Error('boom'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await boot()
    expect(log).toHaveBeenCalledWith('[osm-import-catalog] publish failed:', 'boom')
  })
})
