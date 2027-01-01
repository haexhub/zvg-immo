import { afterEach, describe, expect, it, vi } from 'vitest'
import { auction, locationContext, marketComparison, records, resetExternalEnrichmentMocks } from '~/test-support/external-enrichment'

vi.mock('~/server/utils/auction-record', async () => (await import('~/test-support/external-enrichment')).auctionRecordMock())
vi.mock('~/server/utils/geocode', () => ({ geocodeAddress: vi.fn() }))
vi.mock('~/server/utils/external-data/location-enrichment', async () => (await import('~/test-support/external-enrichment')).locationEnrichmentMock())
// No Postgres in tests by default — matches getPool()'s own "no databaseUrl
// configured" contract instead of the real module memoizing a Pool (or null)
// for the whole file the first time any test happens to call it.
vi.mock('~/server/utils/db', () => ({ getPool: vi.fn(() => null) }))

afterEach(resetExternalEnrichmentMocks)

describe('runExternalEnrichment batch selection', () => {
  it('can scope location enrichment to one country', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ platform: 'se-kronofogden', country: 'se', externalId: '1' }),
      auction({ platform: 'fr-test', country: 'fr', externalId: '2' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const contextAdapter = {
      id: 'osm-fixture',
      sourceVersion: 'v1',
      supports: vi.fn(() => true),
      context: vi.fn(async () => locationContext),
    }

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      country: 'se',
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [contextAdapter],
    })

    expect(summary.processed).toBe(1)
    expect(contextAdapter.context).toHaveBeenCalledTimes(1)
    expect(contextAdapter.context).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'se-kronofogden',
      country: 'se',
      externalId: '1',
    }), null)
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'se-kronofogden:1': expect.objectContaining({
        locationContext,
      }),
    })
  })

  it('queues overlapping task triggers instead of dropping the later scope', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ platform: 'se-kronofogden', country: 'se', externalId: '1' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    let releaseFirst!: () => void
    const firstRunBlocks = new Promise<void>((resolve) => { releaseFirst = resolve })
    const contextAdapter = {
      id: 'osm-fixture',
      sourceVersion: 'v1',
      supports: vi.fn(() => true),
      context: vi.fn(async () => {
        if (contextAdapter.context.mock.calls.length === 1) await firstRunBlocks
        return locationContext
      }),
    }

    const task = (await import('./external-enrichment')).default as {
      run(event?: { payload?: Record<string, unknown> }): Promise<{ result: unknown }>
    }
    const payload = {
      country: 'se',
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [contextAdapter],
      trigger: 'manual',
    }
    const first = task.run({ payload })
    await vi.waitFor(() => expect(contextAdapter.context).toHaveBeenCalledTimes(1))
    const second = task.run({ payload })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(contextAdapter.context).toHaveBeenCalledTimes(1)

    releaseFirst()
    await expect(first).resolves.toMatchObject({ result: expect.objectContaining({ processed: 1 }) })
    await expect(second).resolves.toMatchObject({ result: expect.objectContaining({ processed: 1 }) })
    expect(contextAdapter.context).toHaveBeenCalledTimes(2)
  })

  it('skips a scheduled run while a manual run is active instead of superseding it', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ platform: 'se-kronofogden', country: 'se', externalId: '1' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    let releaseFirst!: () => void
    const firstRunBlocks = new Promise<void>((resolve) => { releaseFirst = resolve })
    const contextAdapter = {
      id: 'osm-fixture',
      sourceVersion: 'v1',
      supports: vi.fn(() => true),
      context: vi.fn(async () => {
        if (contextAdapter.context.mock.calls.length === 1) await firstRunBlocks
        return locationContext
      }),
    }

    const task = (await import('./external-enrichment')).default as {
      run(event?: { payload?: Record<string, unknown> }): Promise<{ result: unknown }>
    }
    const payload = {
      country: 'se',
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [contextAdapter],
    }
    const first = task.run({ payload: { ...payload, trigger: 'manual' } })
    await vi.waitFor(() => expect(contextAdapter.context).toHaveBeenCalledTimes(1))
    // The cron payload carries no trigger.
    await expect(task.run({ payload: { scheduledTime: Date.now() } })).resolves.toStrictEqual({})

    releaseFirst()
    await expect(first).resolves.toMatchObject({ result: expect.objectContaining({ processed: 1 }) })
    expect(contextAdapter.context).toHaveBeenCalledTimes(1)
  })

  it('persists each auction as it finishes, so an abort mid-run keeps already-processed results', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ externalId: '1' }),
      auction({ externalId: '2' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})

    const controller = new AbortController()
    // Simulates a newer trigger superseding this run (runExclusiveTask) right
    // after auction #1's result lands — before auction #2 is even looked at.
    vi.mocked(writeLocationEnrichmentCache).mockImplementation(async (entries) => {
      if ('test:1' in entries) controller.abort(new Error('external-enrichment wurde durch einen neueren Lauf beendet'))
      return true
    })

    const { runExternalEnrichment } = await import('./external-enrichment')
    await expect(runExternalEnrichment({
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [{
        id: 'osm-fixture',
        sourceVersion: 'v1',
        supports: () => true,
        context: vi.fn(async () => locationContext),
      }],
    }, controller.signal)).rejects.toThrow('neueren Lauf')

    // The old batch-at-the-end write would have discarded auction #1's result
    // along with the abort — it must already be persisted by the time we get here.
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:1': expect.objectContaining({ locationContext }),
    })
    expect(writeLocationEnrichmentCache).not.toHaveBeenCalledWith(
      expect.objectContaining({ 'test:2': expect.anything() }),
    )
  })

  it('can limit processed auctions for manual spot runs', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ externalId: '1' }),
      auction({ externalId: '2' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      limit: 1,
      marketAdapters: [{
        id: 'working',
        sourceVersion: 'v1',
        supports: () => true,
        compare: vi.fn(async () => marketComparison),
      }],
    })

    expect(summary.processed).toBe(1)
    expect(summary.written).toBe(1)
  })

  it('defaults to a bounded batch instead of an unscoped sweep when no limit is given', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      ...Array.from({ length: 41 }, (_, i) => auction({ externalId: String(i) })),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      marketAdapters: [{
        id: 'working',
        sourceVersion: 'v1',
        supports: () => true,
        compare: vi.fn(async () => marketComparison),
      }],
    })

    expect(summary.processed).toBe(40)
  })

  it('processes a never-checked auction ahead of an already-checked one when capped by limit', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ externalId: 'checked-yesterday' }),
      auction({ externalId: 'never-checked' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({
      'test:checked-yesterday': {
        platform: 'test',
        externalId: 'checked-yesterday',
        lat: 48.8566,
        lng: 2.3522,
        checkedAt: '2026-08-01T00:00:00.000Z',
        sourceVersion: 'v1',
      },
    })
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const contextAdapter = {
      id: 'osm-fixture',
      sourceVersion: 'v1',
      supports: () => true,
      context: vi.fn(async () => locationContext),
    }

    const { runExternalEnrichment } = await import('./external-enrichment')
    await runExternalEnrichment({
      limit: 1,
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [contextAdapter],
    })

    expect(contextAdapter.context).toHaveBeenCalledWith(
      expect.objectContaining({ externalId: 'never-checked' }),
      null,
    )
  })

  it('reaches auctions with coordinates behind never-checked auctions that cannot be located', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { geocodeAddress } = await import('~/server/utils/geocode')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ externalId: 'uncoded-1', lat: undefined, lng: undefined }),
      auction({ externalId: 'uncoded-2', lat: undefined, lng: undefined }),
      auction({ externalId: 'coded' }),
    ))
    vi.mocked(geocodeAddress).mockResolvedValue(null)
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const marketAdapter = {
      id: 'working',
      sourceVersion: 'v1',
      supports: () => true,
      compare: vi.fn(async () => marketComparison),
    }

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({ limit: 1, marketAdapters: [marketAdapter] })

    expect(summary.skippedMissingCoordinates).toBe(2)
    expect(summary.processed).toBe(1)
    expect(marketAdapter.compare).toHaveBeenCalledWith(expect.objectContaining({ externalId: 'coded' }))
  })

  it('reports a total the run can reach when unlocatable auctions shrink the batch', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { geocodeAddress } = await import('~/server/utils/geocode')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    const taskRuns = await import('~/server/utils/task-runs')
    const progress = vi.spyOn(taskRuns, 'recordTaskRunProgress')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ externalId: 'uncoded', lat: undefined, lng: undefined }),
      auction({ externalId: 'coded' }),
    ))
    vi.mocked(geocodeAddress).mockResolvedValue(null)
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    await runExternalEnrichment({ limit: 40, marketAdapters: [] })

    expect(progress).toHaveBeenLastCalledWith('external-enrichment', expect.objectContaining({ total: 1, processed: 1 }), { flush: true })
  })

  it('bounds the scan past unlocatable auctions, then tops the batch up with located ones', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { geocodeAddress } = await import('~/server/utils/geocode')
    const { readLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      ...Array.from({ length: 10 }, (_, index) => auction({ externalId: `uncoded-${index}`, lat: undefined, lng: undefined })),
      auction({ externalId: 'coded' }),
    ))
    vi.mocked(geocodeAddress).mockResolvedValue(null)
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({ limit: 1, marketAdapters: [] })

    // Without the top-up the ten permanently unlocatable auctions kept every
    // later one from ever being enriched.
    expect(summary.skippedMissingCoordinates).toBe(4)
    expect(summary.processed).toBe(1)
  })

  it('never lets an auction without coordinates and without an address take a batch slot', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { geocodeAddress } = await import('~/server/utils/geocode')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      ...Array.from({ length: 10 }, (_, index) => auction({ externalId: `nowhere-${index}`, lat: undefined, lng: undefined, address: null })),
      auction({ externalId: 'coded' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({ limit: 1, marketAdapters: [] })

    expect(summary.skippedMissingCoordinates).toBe(0)
    expect(summary.processed).toBe(1)
    expect(geocodeAddress).not.toHaveBeenCalled()
  })

  it('treats a stored 0/0 position as missing instead of enriching null island', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { geocodeAddress } = await import('~/server/utils/geocode')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction({ externalId: 'null-island', lat: 0, lng: 0 })))
    vi.mocked(geocodeAddress).mockResolvedValue({ lat: 48.1, lng: 11.6 } as never)
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    await runExternalEnrichment({ marketAdapters: [], landValueAdapters: [], hazardAdapters: [], locationContextAdapters: [] })

    const written = Object.values(vi.mocked(writeLocationEnrichmentCache).mock.calls[0]![0])[0]!
    expect({ lat: written.lat, lng: written.lng }).toEqual({ lat: 48.1, lng: 11.6 })
  })
})
