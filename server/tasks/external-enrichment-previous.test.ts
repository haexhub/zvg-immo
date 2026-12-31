import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Auction, LocationContext } from '~/types/auction'
import { auction, hazard, locationContext, marketComparison, records, resetExternalEnrichmentMocks } from '~/test-support/external-enrichment'

vi.mock('~/server/utils/auction-record', async () => (await import('~/test-support/external-enrichment')).auctionRecordMock())
vi.mock('~/server/utils/geocode', () => ({ geocodeAddress: vi.fn() }))
vi.mock('~/server/utils/external-data/location-enrichment', async () => (await import('~/test-support/external-enrichment')).locationEnrichmentMock())
// No Postgres in tests by default — matches getPool()'s own "no databaseUrl
// configured" contract instead of the real module memoizing a Pool (or null)
// for the whole file the first time any test happens to call it.
vi.mock('~/server/utils/db', () => ({ getPool: vi.fn(() => null) }))

afterEach(resetExternalEnrichmentMocks)

describe('runExternalEnrichment previous results', () => {
  it('persists checkedAt when every adapter finds nothing, so the auction does not stay first forever', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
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
      hazardAdapters: [],
      locationContextAdapters: [],
    })

    expect(summary.processed).toBe(1)
    expect(summary.written).toBe(1)
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:42': expect.objectContaining({
        marketComparison: null,
        landValueBaseline: null,
        hazards: null,
        locationContext: null,
        checkedAt: '2026-07-26T00:00:00.000Z',
      }),
    })
  })

  it('keeps previous results only while the auction stays at the position they were computed for', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { readAuctionRecords } = await import('~/server/utils/auction-record')
    const { readLocationEnrichmentCache, writeLocationEnrichmentCache } = await import('~/server/utils/external-data/location-enrichment')
    vi.mocked(readAuctionRecords).mockResolvedValue(records(
      auction({ externalId: 'same' }),
      auction({ externalId: 'moved' }),
    ))
    const stored = (externalId: string, lat: number) => ({
      platform: 'test',
      externalId,
      lat,
      lng: 2.3522,
      marketComparison,
      hazards: [hazard],
      locationContext,
      checkedAt: '2026-07-01T00:00:00.000Z',
      sourceVersion: 'old',
    })
    vi.mocked(readLocationEnrichmentCache).mockResolvedValue({
      'test:same': stored('same', 48.8566),
      // ~11 km away: the geocode was corrected since the last run.
      'test:moved': stored('moved', 48.7566),
    })
    vi.mocked(writeLocationEnrichmentCache).mockResolvedValue(true)
    const previousSeen: Array<LocationContext | null | undefined> = []

    const { runExternalEnrichment } = await import('./external-enrichment')
    await runExternalEnrichment({
      marketAdapters: [],
      landValueAdapters: [],
      hazardAdapters: [],
      locationContextAdapters: [{
        id: 'osm-fixture',
        sourceVersion: 'v1',
        supports: () => true,
        context: vi.fn(async (_auction: Auction, previous?: LocationContext | null) => {
          previousSeen.push(previous)
          return null
        }),
      }],
    })

    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:same': expect.objectContaining({ marketComparison, hazards: [hazard], locationContext }),
    })
    expect(writeLocationEnrichmentCache).toHaveBeenCalledWith({
      'test:moved': expect.objectContaining({ marketComparison: null, hazards: null, locationContext: null }),
    })
    expect(previousSeen).toContain(null)
    expect(previousSeen).toContain(locationContext)
  })
})

describe('withLocationContextEnhancers', () => {
  it('keeps context from earlier enhancers when a later one throws, and records the failure', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { withLocationContextEnhancers } = await import('./external-enrichment')
    const summary = {
      processed: 0,
      written: 0,
      skippedMissingCoordinates: 0,
      marketComparisons: 0,
      landValueBaselines: 0,
      hazards: 0,
      locationContexts: 0,
      staleResults: 0,
      providerFailures: 0,
      errors: [] as string[],
      durationMs: 0,
    }
    const baseAdapter = {
      id: 'base',
      sourceVersion: 'v1',
      supports: () => true,
      context: vi.fn(async () => locationContext),
    }
    const firstEnhancer = {
      id: 'first',
      sourceVersion: 'v1',
      supports: () => true,
      enhance: vi.fn(async (_auction: Auction, context: LocationContext) => ({ ...context, checkedAt: 'first-applied' })),
    }
    const secondEnhancer = {
      id: 'second',
      sourceVersion: 'v1',
      supports: () => true,
      enhance: vi.fn(async () => {
        throw new Error('rate limited')
      }),
    }

    const adapter = withLocationContextEnhancers(baseAdapter, [firstEnhancer, secondEnhancer], summary)
    const result = await adapter.context(auction(), locationContext)

    expect(firstEnhancer.enhance).toHaveBeenCalledWith(expect.anything(), locationContext, locationContext)
    expect(result?.checkedAt).toBe('first-applied')
    expect(secondEnhancer.enhance).toHaveBeenCalledTimes(1)
    expect(summary.providerFailures).toBe(1)
    expect(summary.errors).toHaveLength(1)
    expect(summary.errors[0]).toContain('second')
  })

  it('restores air quality, climate normals and noise from the previous run when this run cannot refresh them', async () => {
    vi.stubGlobal('defineTask', (def: unknown) => def)
    const { withLocationContextEnhancers } = await import('./external-enrichment')
    const summary = {
      processed: 0,
      written: 0,
      skippedMissingCoordinates: 0,
      marketComparisons: 0,
      landValueBaselines: 0,
      hazards: 0,
      locationContexts: 0,
      staleResults: 0,
      providerFailures: 0,
      errors: [] as string[],
      durationMs: 0,
    }
    const previousContext: LocationContext = {
      ...locationContext,
      environment: {
        ...locationContext.environment,
        airQuality: {
          index: 30,
          level: 'fair',
          particulateMatter10: 12,
          particulateMatter25: 8,
          nitrogenDioxide: 15,
          ozone: 40,
          observedAt: '2026-08-01T00:00:00.000Z',
          sourceLabel: 'CAMS',
          sourceUrl: 'https://example.test/cams',
          checkedAt: '2026-08-01T00:00:00.000Z',
        },
        climateNormals: {
          periodStartYear: 1991,
          periodEndYear: 2020,
          months: [],
          sourceLabel: 'Open-Meteo',
          sourceUrl: 'https://example.test/climate',
          checkedAt: '2026-07-01T00:00:00.000Z',
        },
        reportedNoise: [{
          source: 'road',
          indicator: 'lden',
          level: 'medium',
          bandLabel: '60-64 dB Lden',
          minDb: 60,
          maxDb: 64,
          value: 2,
          sourceLayerName: null,
          sourceLabel: 'EEA',
          sourceUrl: 'https://example.test/eea',
          checkedAt: '2026-06-01T00:00:00.000Z',
        }],
      },
    }
    // This run's OSM rebuild has none of the previous run's enhancer fields yet.
    const freshContext: LocationContext = {
      ...locationContext,
      environment: { ...locationContext.environment, airQuality: null, climateNormals: null, reportedNoise: undefined },
    }
    const baseAdapter = {
      id: 'base',
      sourceVersion: 'v1',
      supports: () => true,
      context: vi.fn(async () => freshContext),
    }
    const failingEnhancer = {
      id: 'cams-air-quality',
      sourceVersion: 'v1',
      supports: () => true,
      enhance: vi.fn(async () => {
        throw new Error('rate limited')
      }),
    }

    const adapter = withLocationContextEnhancers(baseAdapter, [failingEnhancer], summary)
    const result = await adapter.context(auction(), previousContext)

    expect(result?.environment.airQuality).toEqual(previousContext.environment.airQuality)
    expect(result?.environment.climateNormals).toEqual(previousContext.environment.climateNormals)
    expect(result?.environment.reportedNoise).toEqual(previousContext.environment.reportedNoise)
  })
})
