import { expect, it, vi } from 'vitest'
import type { Auction, CrawlResult } from '~/types/auction'
import type { PlatformCrawler } from '../crawlers/types'
import { crawlAll, platforms } from '../crawlers/registry'
import { SourceRateLimitedError } from '../utils/source-rate-limit'
import { recordObservations } from '../utils/history'

vi.mock('../crawlers/registry', () => ({
  crawlAll: vi.fn(),
  ensureEnabledCountriesLoaded: vi.fn(async () => []),
  listRegions: vi.fn(() => []),
  platforms: [],
}))
vi.mock('../utils/current-auctions', () => ({ ensureAuctionIdentity: vi.fn(), upsertCurrentAuctions: vi.fn() }))
vi.mock('../utils/auction-relationships', () => ({ rebuildAutomaticAuctionRelationships: vi.fn() }))
vi.mock('../utils/auction-details', () => ({ writeAuctionDetails: vi.fn() }))
vi.mock('../utils/auction-record', () => ({
  readAuctionRecord: vi.fn(),
  readAuctionRecordsByKeys: vi.fn(async () => new Map()),
  iterateAuctionRecords: vi.fn(async function* () {}),
}))
vi.mock('../utils/artifact-version-state', () => ({ readLatestArtifactVersions: vi.fn(async () => new Map()) }))
vi.mock('../utils/auction-fetch-state', async () => ({
  // Pure comparison the work selection relies on; keep the real one.
  upstreamUpdatedSinceDetail: (await vi.importActual<typeof import('../utils/auction-fetch-state')>('../utils/auction-fetch-state')).upstreamUpdatedSinceDetail,
  readAuctionFetchStates: vi.fn(async () => new Map()),
  writeAuctionCrawlFetchState: vi.fn(),
  writeAuctionEnrichClaim: vi.fn(),
  writeAuctionPhotoPipelineState: vi.fn(),
}))
vi.mock('../utils/exchange-rate', () => ({ loadRatesOrPegged: vi.fn(async () => ({})), deriveMarketValueEur: vi.fn() }))
vi.mock('../utils/alert-matching', () => ({ matchAlerts: vi.fn() }))
vi.mock('../utils/extract/native-images', () => ({ downloadNativeImages: vi.fn() }))
vi.mock('../utils/extract/document-images', () => ({ extractDocumentPhotos: vi.fn() }))
vi.mock('../utils/extract/llm-documents-live', () => ({
  prepareLiveLlmDocuments: vi.fn(async () => ({
    documentSetComplete: true,
    documentSetItems: [],
    documents: [],
    errors: [],
  })),
}))
vi.mock('../utils/image-storage', () => ({
  imagesBucketConfigured: vi.fn(() => false),
  mimeTypeFor: vi.fn(),
  uploadImage: vi.fn(),
}))
vi.mock('../utils/raw-archive', () => ({
  archiveAuction: vi.fn(),
  archiveDocumentSet: vi.fn(),
  archivePhotoBlob: vi.fn(),
}))
vi.mock('../utils/verkehrswert-cache', () => ({
  cacheKey: (platform: string, externalId: string) => `${platform}:${externalId}`,
  readVerkehrswertCache: vi.fn(async () => ({})),
}))
vi.mock('../utils/history', () => ({ recordObservations: vi.fn() }))
vi.mock('../utils/crawl-state', () => ({ recordCrawlScope: vi.fn() }))
vi.mock('../utils/task-runs', () => ({
  recordTaskRunStart: vi.fn(),
  recordTaskRunEnd: vi.fn(),
  recordTaskRunProgress: vi.fn(),
}))
vi.mock('../utils/task-run-errors', () => ({ recordTaskRunError: vi.fn() }))
vi.mock('../utils/automatic-task-gate', () => ({ isAutomaticCrawlingEnabled: vi.fn(async () => true) }))
vi.stubGlobal('defineTask', (definition: unknown) => definition)

const { runEnrich } = await import('./enrich')

function auction(): Auction {
  return {
    platform: 'test-platform',
    country: 'de',
    region: 'Berlin',
    externalId: '42',
    caseNumber: '1 K 1/26',
    authority: 'AG Berlin',
    title: 'Wohnhaus',
    address: null,
    marketValueEur: null,
    marketValueText: null,
    auctionDateIso: '2026-09-01T10:00:00.000Z',
    auctionDateText: '01.09.2026',
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    pdfUrlUpstream: null,
    detailUrl: null,
    detailUrlUpstream: null,
    attachments: [],
    description: null,
    photoCount: 0,
    thumbnailUrl: null,
  }
}

function crawlResult(auctions: Auction[]): CrawlResult & { errors: [] } {
  return {
    platform: 'all',
    platformsSucceeded: ['zvg-portal'],
    source: 'all',
    countries: ['de'],
    regions: ['Berlin'],
    fetchedAt: '2026-08-02T10:00:00.000Z',
    totalReported: auctions.length,
    auctions,
    errors: [],
  }
}

it('releases the embedded photos of deferred listings before they are persisted', async () => {
  const enrichOne = vi.fn().mockRejectedValue(new SourceRateLimitedError('portal refuses requests'))
  ;(platforms as unknown as PlatformCrawler[]).push({ id: 'test-platform', enrichOne } as never)
  const listings = Array.from({ length: 30 }, (_, i) => (
    { ...auction(), externalId: String(100 + i), photoUrls: ['data:image/jpeg;base64,AAAA'] }))
  vi.mocked(crawlAll).mockResolvedValue(crawlResult(listings))
  let persisted = ''
  vi.mocked(recordObservations).mockImplementation(async (result) => {
    persisted = JSON.stringify(result.auctions)
  })

  const outcome = await runEnrich({ country: 'de' })

  expect(outcome.result).toMatchObject({ deferred: 30 })
  expect(persisted).toContain('"externalId":"129"')
  expect(persisted).not.toContain('data:image')
})
