import { vi } from 'vitest'
import type { Auction, HazardAssessment, LandValueBaseline, LocationContext, MarketComparison } from '~/types/auction'

/** Module mocks and fixtures shared by the external-enrichment test files.
 *  Use the factories as `vi.mock(path, async () => (await import(...)).xMock())`. */
export function auctionRecordMock() {
  const readAuctionRecord = vi.fn()
  const readAuctionRecords = vi.fn()
  type Rec = { auction: { platform: string; externalId: string } }
  const keyOf = (platform: string, externalId: string) => `${platform}:${externalId}`
  // The task streams identities first and then loads just the batch. The shim
  // streams whatever each test stubs on readAuctionRecords, remembers it, and
  // serves the by-key load from that (falling back to readAuctionRecord) — so
  // the two phases behave like the real functions without touching the spies.
  let streamed: Rec[] = []
  return {
    readAuctionRecord,
    readAuctionRecords,
    iterateAuctionRecords: (...args: unknown[]) => (async function* () {
      streamed = (await readAuctionRecords(...args)) ?? []
      yield* streamed
    })(),
    readAuctionRecordsByKeys: async (keys: Array<{ platform: string; externalId: string }>) => {
      const known = new Map<string, Rec>(streamed.map((r) => [keyOf(r.auction.platform, r.auction.externalId), r]))
      const out = new Map<string, Rec>()
      for (const { platform, externalId } of keys) {
        const key = keyOf(platform, externalId)
        const record = known.get(key) ?? await readAuctionRecord(platform, externalId)
        if (record) out.set(key, record)
      }
      return out
    },
  }
}

export function locationEnrichmentMock() {
  type Entry = { checkedAt: string; locationContext?: { source: { id: string } } | null }
  // Tests stub the stored enrichment as one cache object. The task reads two
  // columns for every auction plus the stored entry of each batch item, so both
  // readers are derived from that object (and stay overridable per test).
  const readLocationEnrichmentCache = vi.fn()
  const readLocationEnrichment = vi.fn(async (platform: string, externalId: string) =>
    ((await readLocationEnrichmentCache()) as Record<string, Entry> | undefined)?.[`${platform}:${externalId}`] ?? null)
  const toLocationEnrichmentStaleness = (entry: Entry) => ({
    checkedAt: entry.checkedAt,
    locationContextSourceId: entry.locationContext?.source.id ?? null,
  })
  return {
    readLocationEnrichment,
    readLocationEnrichmentCache,
    readLocationEnrichmentStaleness: async () => new Map(
      Object.entries(((await readLocationEnrichmentCache()) as Record<string, Entry> | undefined) ?? {})
        .map(([key, entry]) => [key, toLocationEnrichmentStaleness(entry)]),
    ),
    toLocationEnrichmentStaleness,
    writeLocationEnrichmentCache: vi.fn(),
  }
}

export function auction(overrides: Partial<Auction> = {}): Auction {
  return {
    platform: 'test',
    country: 'fr',
    region: 'Paris',
    externalId: '42',
    caseNumber: 'FR-42',
    authority: 'Tribunal',
    title: 'Maison',
    address: 'Paris',
    marketValueEur: 400_000,
    marketValueText: '400.000 EUR',
    auctionDateIso: null,
    auctionDateText: null,
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl: null,
    pdfUrlUpstream: null,
    detailUrlUpstream: null,
    attachments: [],
    description: null,
    photoCount: 0,
    thumbnailUrl: null,
    lat: 48.8566,
    lng: 2.3522,
    ...overrides,
  }
}

export function records(...auctions: Auction[]) {
  return auctions.map((value) => ({
    auction: value,
    detailsId: null,
    detailsVersion: null,
    artifactVersionId: null,
  }))
}

export const marketComparison: MarketComparison = {
  pricePerSqm: 4000,
  basis: 'livingArea',
  areaSqm: 100,
  regionLabel: 'Paris',
  propertyClass: 'house',
  medianPricePerSqm: 5000,
  p25PricePerSqm: 4500,
  p75PricePerSqm: 5500,
  deltaPctVsMedian: -20,
  verdict: 'cheaper',
  samples: 11,
  sources: [{ id: 'fr-dvf-geolocated', label: 'DVF', url: 'https://example.test/dvf', licenseNote: 'Fixture' }],
}

export const landValueBaseline: LandValueBaseline = {
  valueEurPerSqm: 850,
  regionLabel: 'Berlin',
  zoneLabel: 'Zone 1',
  distanceMeters: 50,
  source: { id: 'de-boris-d', label: 'BORIS-D', url: 'https://example.test/boris', licenseNote: 'Fixture' },
  checkedAt: '2026-07-26T00:00:00.000Z',
}

export const hazard: HazardAssessment = {
  hazard: 'flood',
  status: 'outside',
  severity: 'unknown',
  distanceMeters: 1200,
  sourceLabel: 'EU Flood Risk Areas',
  sourceUrl: 'https://example.test/flood',
  checkedAt: '2026-07-26T00:00:00.000Z',
}

export const locationContext: LocationContext = {
  nearbyPlaces: [{ name: 'Paris', kind: 'city', distanceMeters: 500, population: 2_100_000 }],
  mobility: {
    publicTransportLevel: 'excellent',
    nearestStopDistanceMeters: 120,
    stopCountWithin1000m: 25,
    stopCountWithin3000m: 80,
    nearestRailStationDistanceMeters: 300,
    roadAccessLevel: 'major',
    nearestMajorRoadDistanceMeters: 450,
    majorRoadKinds: ['primary'],
    nearestFerryTerminalDistanceMeters: null,
    hasFerryRouteNearby: false,
    ferryAccessLikely: false,
  },
  neighborhood: {
    settlementPattern: 'urban',
    buildingCountWithin500m: 180,
    buildingDensityPerSqKm: 229,
    amenityCountWithin1000m: 45,
    vacantOrRuinCountWithin500m: 0,
    notes: [{ code: 'building_count_500m', params: { count: 180 } }],
  },
  amenities: [
    { kind: 'groceries', nearestDistanceMeters: 250, countWithin1000m: 4, countWithin3000m: 12, countWithin5000m: 20 },
    { kind: 'education', nearestDistanceMeters: 500, countWithin1000m: 2, countWithin3000m: 8, countWithin5000m: 11 },
    { kind: 'healthcare', nearestDistanceMeters: 700, countWithin1000m: 1, countWithin3000m: 6, countWithin5000m: 10 },
    { kind: 'hospital', nearestDistanceMeters: 2000, countWithin1000m: 0, countWithin3000m: 1, countWithin5000m: 2 },
    { kind: 'pharmacy', nearestDistanceMeters: 450, countWithin1000m: 2, countWithin3000m: 5, countWithin5000m: 7 },
    { kind: 'banking', nearestDistanceMeters: 300, countWithin1000m: 3, countWithin3000m: 10, countWithin5000m: 15 },
    { kind: 'fuel', nearestDistanceMeters: 1500, countWithin1000m: 0, countWithin3000m: 2, countWithin5000m: 4 },
    { kind: 'food', nearestDistanceMeters: 120, countWithin1000m: 15, countWithin3000m: 45, countWithin5000m: 80 },
    { kind: 'restaurant', nearestDistanceMeters: 120, countWithin1000m: 10, countWithin3000m: 30, countWithin5000m: 55 },
    { kind: 'cafe', nearestDistanceMeters: 180, countWithin1000m: 5, countWithin3000m: 15, countWithin5000m: 25 },
    { kind: 'leisure', nearestDistanceMeters: 350, countWithin1000m: 4, countWithin3000m: 18, countWithin5000m: 30 },
    { kind: 'recreation', nearestDistanceMeters: 350, countWithin1000m: 4, countWithin3000m: 18, countWithin5000m: 30 },
  ],
  environment: {
    industrialCountWithin1000m: 0,
    industrialCountWithin3000m: 1,
    commercialCountWithin1000m: 2,
    commercialCountWithin3000m: 6,
    nearestIndustrialDistanceMeters: 1800,
    nearestCommercialDistanceMeters: 300,
    nearestHeavyIndustryDistanceMeters: null,
    heavyIndustryKinds: [],
    heavyIndustrySites: [],
    noisyRoadLevel: 'medium',
    aviationNoiseLevel: 'medium',
    nearestMotorwayDistanceMeters: 2200,
    nearestPrimaryRoadDistanceMeters: 600,
    nearestAirportDistanceMeters: 6500,
    nearestRunwayDistanceMeters: 7200,
    nearestHelipadDistanceMeters: null,
    nearestAirportName: null,
    nearestAirportKind: 'unknown',
    riskSignals: ['motorway_near', 'runway_near'],
  },
  demographics: {
    youthSignal: 'high',
    employmentSignal: 'high',
    declineRisk: 'low',
    universityDistanceMeters: 1200,
    schoolOrChildcareCountWithin3000m: 12,
    workplaceSignalCountWithin5000m: 35,
    reasons: ['university_nearby', 'many_workplace_signals'],
    caveats: ['demographic_proxy_only'],
  },
  mapFeatures: [
    { kind: 'groceries', name: 'Supermarkt', lat: 48.857, lng: 2.353, distanceMeters: 120, osmType: 'node', osmId: 1 },
    { kind: 'public_transport', name: 'Haltestelle', lat: 48.858, lng: 2.354, distanceMeters: 180, osmType: 'node', osmId: 2 },
    { kind: 'hospital', name: 'Klinik', lat: 48.859, lng: 2.355, distanceMeters: 900, osmType: 'node', osmId: 3 },
    { kind: 'restaurant', name: 'Bistro', lat: 48.86, lng: 2.356, distanceMeters: 220, osmType: 'node', osmId: 4 },
    { kind: 'runway', name: 'Runway 08/26', lat: 48.87, lng: 2.37, distanceMeters: 7200, osmType: 'way', osmId: 5 },
  ],
  quality: {
    score: 92,
    verdict: 'excellent',
    strengths: ['excellent_public_transport'],
    weaknesses: [],
    caveats: ['osm_heuristic'],
  },
  source: {
    id: 'openstreetmap-overpass',
    label: 'OpenStreetMap / Overpass',
    url: 'https://example.test/osm',
    licenseNote: 'Fixture',
  },
  checkedAt: '2026-07-26T00:00:00.000Z',
}

export async function resetExternalEnrichmentMocks() {
  vi.unstubAllGlobals()
  // clearAllMocks only drops recorded calls, so a getPool() stubbed with a
  // fake app_settings pool would otherwise keep serving DB overrides to every
  // later test in this file.
  const { getPool } = await import('~/server/utils/db')
  vi.mocked(getPool).mockReturnValue(null)
  vi.resetModules()
  vi.clearAllMocks()
}
