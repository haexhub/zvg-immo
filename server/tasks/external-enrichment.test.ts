import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { auction, hazard, landValueBaseline, locationContext, marketComparison, records, resetExternalEnrichmentMocks } from '~/test-support/external-enrichment'

vi.mock('~/server/utils/auction-record', async () => (await import('~/test-support/external-enrichment')).auctionRecordMock())
vi.mock('~/server/utils/geocode', () => ({ geocodeAddress: vi.fn() }))
vi.mock('~/server/utils/external-data/location-enrichment', async () => (await import('~/test-support/external-enrichment')).locationEnrichmentMock())
// No Postgres in tests by default — matches getPool()'s own "no databaseUrl
// configured" contract instead of the real module memoizing a Pool (or null)
// for the whole file the first time any test happens to call it.
vi.mock('~/server/utils/db', () => ({ getPool: vi.fn(() => null) }))

afterEach(resetExternalEnrichmentMocks)

describe('runExternalEnrichment', () => {
  it('reads only the requested auction for per-auction runs', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecord, readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichment, readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecord).mockResolvedValue({
      auction: auction({ platform: 'zvg-portal', externalId: '123' }),
      detailsId: null,
      detailsVersion: null,
      artifactVersionId: null,
    })
    // Read twice for a single-auction run: once to pick the batch, once for the item's previous entry.
    // `Once`, not a persistent override: the default derives it from the stubbed cache for every later test.
    vi.mocked(readLocationEnrichment).mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      platform: 'zvg-portal',
      externalId: '123',
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [],
    })

    expect(readAuctionRecord).toHaveBeenCalledWith('zvg-portal', '123')
    expect(readAuctionRecords).not.toHaveBeenCalled()
    expect(readLocationEnrichment).toHaveBeenCalledWith('zvg-portal', '123')
    expect(readLocationEnrichmentCache).not.toHaveBeenCalled()
    expect(summary).toMatchObject({ processed: 1, written: 1 })
  })

  it('aborts instead of overwriting stored enrichment when the previous entries cannot be read', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockRejectedValue(new Error('query_timeout'))

    const { runExternalEnrichment } = await import('./external-enrichment')
    await expect(runExternalEnrichment({
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [],
    })).rejects.toThrow('query_timeout')
    expect(writeLocationEnrichmentCache).not.toHaveBeenCalled()
  })

  it('skips only an auction whose detail read fails and continues the batch', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichment, readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ externalId: 'failed-read' }),
      auction({ externalId: 'healthy' }),
    ))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(readLocationEnrichment)
      .mockRejectedValueOnce(new Error('query_timeout'))
      .mockResolvedValueOnce(null)
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [],
    })

    expect(summary).toMatchObject({ processed: 2, written: 1 })
    expect(summary.errors).toEqual([
      'Gespeichertes Enrichment für test/failed-read konnte nicht gelesen werden: query_timeout',
    ])
    expect(writeLocationEnrichmentCache).toHaveBeenCalledTimes(1)
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:healthy': expect.anything(),
    })
  })

  it('writes cached enrichment from market, land-value and hazard adapters', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      now: new Date('2026-07-26T00:00:00.000Z'),
      marketAdapters: [{
        id: 'dvf-fixture',
        sourceVersion: 'v1',
        supports: () => true,
        compare: vi.fn(async () => marketComparison),
      }],
      landValueAdapters: [{
        id: 'boris-fixture',
        sourceVersion: 'v1',
        supports: () => true,
        baseline: vi.fn(async () => landValueBaseline),
      }],
      hazardAdapters: [{
        id: 'flood-fixture',
        sourceVersion: 'v1',
        supports: () => true,
        assess: vi.fn(async () => [hazard]),
      }],
    })

    expect(summary).toMatchObject({
      processed: 1,
      written: 1,
      marketComparisons: 1,
      landValueBaselines: 1,
      hazards: 1,
      locationContexts: 0,
      staleResults: 0,
      providerFailures: 0,
    })
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:42': {
        platform: 'test',
        externalId: '42',
        lat: 48.8566,
        lng: 2.3522,
        marketComparison,
        landValueBaseline,
        hazards: [hazard],
        locationContext: null,
        checkedAt: '2026-07-26T00:00:00.000Z',
        sourceVersion: 'dvf-fixture@v1,boris-fixture@v1,flood-fixture@v1',
      },
    })
  })

  it('uses cache-only geocoding and skips auctions without coordinates', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { geocodeAddress } = await import('~/server/utils/geocode')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction({ lat: undefined, lng: undefined })))
    vi.mocked(geocodeAddress).mockResolvedValue(null)
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment()

    expect(geocodeAddress).toHaveBeenCalledWith('Paris', 'fr', { fetchMissing: false })
    expect(summary.skippedMissingCoordinates).toBe(1)
    expect(summary.processed).toBe(0)
    expect(writeLocationEnrichmentCache).not.toHaveBeenCalled()
  })

  it('counts provider failures and continues with other adapters', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      marketAdapters: [
        {
          id: 'failing',
          sourceVersion: 'v1',
          supports: () => true,
          compare: vi.fn(async () => { throw new Error('boom') }),
        },
        {
          id: 'working',
          sourceVersion: 'v1',
          supports: () => true,
          compare: vi.fn(async () => marketComparison),
        },
      ],
    })

    expect(summary.providerFailures).toBe(1)
    expect(summary.errors).toEqual(['failing market für test/42: boom'])
    expect(summary.marketComparisons).toBe(1)
    expect(summary.written).toBe(1)
  })

  it('writes flood hazards from the default configured GeoJSON adapter', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    vi.stubGlobal('useRuntimeConfig', () => ({
      externalData: {
        frDvfCachePath: '',
        euFloodRiskGeoJsonPath: join(process.cwd(), 'server/utils/external-data/fixtures/eu-flood-risk-zones.fixture.geojson'),
      },
    }))
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      now: new Date('2026-07-26T00:00:00.000Z'),
      marketAdapters: [],
      landValueAdapters: [],
    })

    expect(summary).toMatchObject({
      processed: 1,
      written: 1,
      hazards: 1,
      staleResults: 0,
      providerFailures: 0,
    })
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:42': expect.objectContaining({
        hazards: [expect.objectContaining({
          hazard: 'flood',
          status: 'inside',
          severity: 'medium',
          sourceLabel: 'EU Flood Risk Areas',
          checkedAt: '2026-07-26T00:00:00.000Z',
        })],
        sourceVersion: expect.stringContaining('eu-flood-risk-file-cache@'),
      }),
    })
  })

  it('an admin-configured DB override wins over the env-configured GeoJSON path', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    vi.stubGlobal('useRuntimeConfig', () => ({
      externalData: { frDvfCachePath: '', euFloodRiskGeoJsonPath: join(process.cwd(), 'nonexistent.geojson') },
    }))
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { getPool } = await import('~/server/utils/db')
    const overridePath = join(process.cwd(), 'server/utils/external-data/fixtures/eu-flood-risk-zones.fixture.geojson')
    const rows = new Map<string, unknown>([['external_data_config_eu-flood-risk-areas', { geoJsonPath: overridePath }]])
    vi.mocked(getPool).mockReturnValue({
      query: async (sql: string, params: unknown[] = []) => {
        const [key] = params as [string]
        return sql.includes('SELECT value FROM app_settings WHERE key =') && rows.has(key)
          ? { rows: [{ value: rows.get(key) }] }
          : { rows: [] }
      },
    } as never)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      now: new Date('2026-07-26T00:00:00.000Z'),
      marketAdapters: [],
      landValueAdapters: [],
    })

    expect(summary.hazards).toBe(1)
  })

  it('skips only the flood source when its configured GeoJSON cache is missing', async () => {
    // The polygon cache is imported out-of-band, so a path set from /settings
    // is legitimately absent until the first import succeeds. That must not
    // reject the whole run and take market/location enrichment with it.
    vi.stubGlobal('defineTask', (def: unknown) => def)
    vi.stubGlobal('useRuntimeConfig', () => ({
      externalData: { euFloodRiskGeoJsonPath: join(process.cwd(), 'nonexistent.geojson') },
    }))
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      now: new Date('2026-07-26T00:00:00.000Z'),
      marketAdapters: [],
      landValueAdapters: [],
      locationContextAdapters: [{
        id: 'osm-fixture',
        sourceVersion: 'v1',
        supports: () => true,
        context: vi.fn(async () => locationContext),
      }],
    })

    expect(summary.hazards).toBe(0)
    expect(summary.locationContexts).toBe(1)
    expect(summary.written).toBe(1)
    expect(summary.providerFailures).toBe(1)
    expect(summary.errors[0]).toContain('nonexistent.geojson')
  })

  it('writes wildfire hazards from the default configured EFFIS burnt-area cache adapter', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    vi.stubGlobal('useRuntimeConfig', () => ({
      externalData: {
        frDvfCachePath: '',
        copernicusEffisCachePath: join(process.cwd(), 'server/utils/external-data/fixtures/copernicus-effis-burnt-area.fixture.json'),
      },
    }))
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      now: new Date('2026-07-26T00:00:00.000Z'),
      marketAdapters: [],
      landValueAdapters: [],
    })

    expect(summary).toMatchObject({ processed: 1, written: 1, hazards: 1, providerFailures: 0 })
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:42': expect.objectContaining({
        hazards: [expect.objectContaining({
          hazard: 'wildfire',
          status: 'inside',
          severity: 'low',
          sourceLabel: 'Copernicus EFFIS MODIS Burnt Area',
          checkedAt: '2026-07-26T00:00:00.000Z',
        })],
        sourceVersion: expect.stringContaining('copernicus-effis-burnt-area-file-cache@'),
      }),
    })
  })

  it('records a failure when the configured EFFIS cache is missing', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    vi.stubGlobal('useRuntimeConfig', () => ({
      externalData: {
        frDvfCachePath: '',
        copernicusEffisCachePath: join(process.cwd(), 'nonexistent-effis.json'),
      },
    }))
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      marketAdapters: [],
      landValueAdapters: [],
      locationContextAdapters: [],
    })

    expect(summary).toMatchObject({ processed: 1, written: 1, hazards: 0, providerFailures: 1 })
    expect(summary.errors).toHaveLength(1)
    expect(summary.errors[0]).toContain('nonexistent-effis.json')
  })

  it('counts stale hazard results separately', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      hazardAdapters: [{
        id: 'stale-flood',
        sourceVersion: 'v1',
        supports: () => true,
        assess: vi.fn(async () => [{ ...hazard, stale: true }]),
      }],
      marketAdapters: [],
      landValueAdapters: [],
    })

    expect(summary.hazards).toBe(1)
    expect(summary.staleResults).toBe(1)
  })

  it('writes location context from adapter and preserves it in the source version', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(auction()))
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({})
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)

    const { runExternalEnrichment } = await import('./external-enrichment')
    const summary = await runExternalEnrichment({
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [{
        id: 'osm-fixture',
        sourceVersion: 'v1',
        supports: () => true,
        context: vi.fn(async () => locationContext),
      }],
    })

    expect(summary.locationContexts).toBe(1)
    expect(summary.written).toBe(1)
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:42': expect.objectContaining({
        locationContext,
        sourceVersion: 'osm-fixture@v1',
      }),
    })
  })
})
