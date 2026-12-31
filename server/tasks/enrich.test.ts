import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readAuctionActivity } from '../utils/auction-activity'
import type { Attachment, Auction, CrawlResult } from '~/types/auction'
import type { PlatformCrawler } from '../crawlers/types'
import type { AuctionFetchState } from '../utils/auction-fetch-state'
import { crawlAll, platforms } from '../crawlers/registry'
import { SourceRateLimitedError } from '../utils/source-rate-limit'
import { ensureAuctionIdentity, upsertCurrentAuctions } from '../utils/current-auctions'
import { writeAuctionDetails } from '../utils/auction-details'
import { iterateAuctionRecords, readAuctionRecord, readAuctionRecordMap } from '../utils/auction-record'
import { readLatestArtifactVersions } from '../utils/artifact-version-state'
import {
  readAuctionFetchStates,
  writeAuctionCrawlFetchState,
  writeAuctionEnrichClaim,
  writeAuctionPhotoPipelineState,
} from '../utils/auction-fetch-state'
import { downloadNativeImages } from '../utils/extract/native-images'
import { extractDocumentPhotos } from '../utils/extract/document-images'
import { prepareLiveLlmDocuments } from '../utils/extract/llm-documents-live'
import { archiveAuction, archiveDocumentSet } from '../utils/raw-archive'
import { recordObservations } from '../utils/history'
import { recordCrawlScope } from '../utils/crawl-state'
import { recordTaskRunStart } from '../utils/task-runs'
import { seedListDetails } from '../utils/list-details-seed'

vi.mock('../crawlers/registry', () => ({
  crawlAll: vi.fn(),
  ensureEnabledCountriesLoaded: vi.fn(async () => []),
  listRegions: vi.fn(() => []),
  platforms: [],
}))
vi.mock('../utils/current-auctions', () => ({ ensureAuctionIdentity: vi.fn(), upsertCurrentAuctions: vi.fn() }))
vi.mock('../utils/auction-relationships', () => ({ rebuildAutomaticAuctionRelationships: vi.fn() }))
vi.mock('../utils/auction-details', () => ({ writeAuctionDetails: vi.fn() }))
vi.mock('../utils/list-details-seed', () => ({ seedListDetails: vi.fn() }))
vi.mock('../utils/auction-record', () => {
  const readAuctionRecordMap = vi.fn()
  // By-key reads (finalize, scoped retry) are served from the map each test
  // prepares; the run-start summaries come from the streamed read.
  return {
    readAuctionRecord: vi.fn(),
    readAuctionRecordMap,
    readAuctionRecordsByKeys: (...args: unknown[]) => readAuctionRecordMap(...args),
    iterateAuctionRecords: vi.fn(),
  }
})
vi.mock('../utils/artifact-version-state', () => ({ readLatestArtifactVersions: vi.fn() }))
vi.mock('../utils/auction-fetch-state', async () => ({
  // Pure comparison the work selection relies on; keep the real one.
  upstreamUpdatedSinceDetail: (await vi.importActual<typeof import('../utils/auction-fetch-state')>('../utils/auction-fetch-state')).upstreamUpdatedSinceDetail,
  readAuctionFetchStates: vi.fn(),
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

const { runEnrich, runEnrichTask } = await import('./enrich')

// The production registry intentionally exposes an immutable platform list;
// this test's mocked list is mutable so it can install a single fake crawler.
const testPlatforms = platforms as unknown as PlatformCrawler[]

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

function fetchState(overrides: Partial<AuctionFetchState> = {}): AuctionFetchState {
  return {
    platform: 'test-platform',
    externalId: '42',
    pdfUrl: null,
    pdfUrlUpstream: null,
    detailUrl: null,
    detailUrlUpstream: null,
    attachments: [],
    photoUrls: ['https://example.test/front.jpg'],
    sourceUpdatedIso: null,
    detailFetchedAt: '2026-08-01T10:00:00.000Z',
    detailSourceUpdatedIso: null,
    enrichClaimedAt: null,
    llmBatchJob: null,
    llmArtifactVersionId: null,
    llmRulesHint: null,
    llmFailures: 0,
    llmLastAttemptedAt: null,
    llmClaimedAt: null,
    photosCheckedAt: null,
    photoFailures: 0,
    photoLastAttemptedAt: null,
    photoPipelineVersion: 1,
    updatedAt: '2026-08-01T10:00:00.000Z',
    ...overrides,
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

beforeEach(() => {
  vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map())
  vi.mocked(readLatestArtifactVersions).mockResolvedValue(new Map())
  vi.mocked(readAuctionRecordMap).mockResolvedValue(new Map())
  vi.mocked(iterateAuctionRecords).mockImplementation(async function* () {})
  vi.mocked(readAuctionRecord).mockResolvedValue(null)
  vi.mocked(writeAuctionDetails).mockResolvedValue({ version: 1, changed: true })
  vi.mocked(downloadNativeImages).mockResolvedValue([])
})

afterEach(() => vi.clearAllMocks())

describe('runEnrich structured persistence', () => {
  it('passes an explicit country to the crawl and persists the empty result', async () => {
    const result = crawlResult([])
    vi.mocked(crawlAll).mockResolvedValue(result)

    const outcome = await runEnrich({ country: 'de' })

    expect(crawlAll).toHaveBeenCalledWith(expect.objectContaining({ country: 'de' }))
    expect(ensureAuctionIdentity).toHaveBeenCalledWith([])
    expect(writeAuctionCrawlFetchState).toHaveBeenCalledWith([])
    expect(recordObservations).toHaveBeenCalledWith(result, expect.any(String), 'detail')
    expect(upsertCurrentAuctions).toHaveBeenCalledWith([], expect.any(String))
    expect(outcome.result).toMatchObject({ crawled: 0, archived: 0, failed: 0 })
  })

  it('creates an identity before archiving a regional listing', async () => {
    const listing = auction()
    const result = crawlResult([listing])
    vi.mocked(crawlAll).mockImplementation(async (options) => {
      await options?.onRegionResult?.('de', 'Berlin', result)
      return result
    })

    await runEnrich({ country: 'de', recordCrawlScope: true })

    expect(recordCrawlScope).toHaveBeenCalledWith('de', 'Berlin', result, expect.any(String))
    expect(ensureAuctionIdentity).toHaveBeenCalledWith([listing])
    expect(seedListDetails).toHaveBeenCalledWith([listing], undefined)
    expect(archiveAuction).toHaveBeenCalledWith(listing, expect.any(String))
    expect(vi.mocked(ensureAuctionIdentity).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(archiveAuction).mock.invocationCallOrder[0]!)
    expect(writeAuctionDetails).toHaveBeenCalledWith(
      listing,
      expect.objectContaining({ source: 'rules', confidence: 'low' }),
      { artifactVersionId: null, ownsPhotoSet: true },
    )
  })

  it('claims an identity before working on it and clears the claim once the iteration finishes', async () => {
    const listing = auction()
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))

    await runEnrich({ country: 'de' })

    expect(writeAuctionEnrichClaim).toHaveBeenNthCalledWith(1, 'test-platform', '42', expect.any(String))
    expect(writeAuctionEnrichClaim).toHaveBeenNthCalledWith(2, 'test-platform', '42', null)
    // writeAuctionPhotoPipelineState is per-item-only (unlike
    // writeAuctionCrawlFetchState, which is also called once up front for the
    // raw region-crawl result before this worker loop even starts) — a solid
    // anchor for "the claim was set before this iteration's work began".
    expect(vi.mocked(writeAuctionEnrichClaim).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(writeAuctionPhotoPipelineState).mock.invocationCallOrder[0]!)
  })

  it('reports a per-item state-write failure and keeps working the remaining items', async () => {
    const first = auction()
    const second = { ...auction(), externalId: '43' }
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([first, second]))
    vi.mocked(writeAuctionPhotoPipelineState).mockRejectedValueOnce(new Error('connection reset'))

    const outcome = await runEnrich({ country: 'de' })

    expect(outcome.result).toMatchObject({ archived: 1, failed: 1 })
    expect(outcome.warning).toContain('connection reset')
    expect(writeAuctionEnrichClaim).toHaveBeenCalledWith('test-platform', '42', null)
    expect(writeAuctionEnrichClaim).toHaveBeenCalledWith('test-platform', '43', null)
  })

  it('counts an auction with several errors once as failed and not as archived', async () => {
    const listing = { ...auction(), photoUrls: ['https://example.test/front.jpg'] }
    testPlatforms.push({ id: 'test-platform', enrichOne: vi.fn().mockRejectedValue(new Error('HTTP 503')) } as never)
    try {
      vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))
      // A prior detail fetch lets the photo step run, and fail, after the
      // detail fetch itself failed.
      vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([['test-platform:42', fetchState()]]))
      vi.mocked(downloadNativeImages).mockRejectedValue(new Error('image timeout'))

      const outcome = await runEnrich({ country: 'de' })

      expect(outcome.result).toMatchObject({ todo: 1, archived: 0, failed: 1, errors: 2 })
    } finally {
      testPlatforms.splice(0, testPlatforms.length)
    }
  })

  it('keeps an aborted run pending until every sibling worker settled its in-flight item', async () => {
    const first = auction()
    const second = { ...auction(), externalId: '43' }
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([first, second]))
    const controller = new AbortController()
    let releaseFirst!: () => void
    const firstBlocks = new Promise<void>((resolve) => { releaseFirst = resolve })
    vi.mocked(readAuctionRecord).mockImplementation(async (_platform, externalId) => {
      if (externalId === '42') {
        await firstBlocks
        return null
      }
      controller.abort(new Error('enrich wurde durch einen neueren Lauf beendet'))
      throw new Error('aborted mid-item')
    })

    let settled = false
    const run = runEnrich({ country: 'de' }, controller.signal).finally(() => { settled = true })
    await vi.waitFor(() => expect(writeAuctionEnrichClaim).toHaveBeenCalledWith('test-platform', '43', null))
    await new Promise((resolve) => setTimeout(resolve, 0))
    // The task lock is released only when runEnrich settles; the sibling
    // still working on #42 must not be left running past that point.
    expect(settled).toBe(false)

    releaseFirst()
    await expect(run).rejects.toThrow('enrich wurde durch einen neueren Lauf beendet')
    expect(writeAuctionEnrichClaim).toHaveBeenCalledWith('test-platform', '42', null)
  })

  it('checks native photos on the first pass and writes details only once', async () => {
    const listing = { ...auction(), photoUrls: ['https://example.test/front.jpg'] }
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))

    await runEnrich({ country: 'de' })

    expect(downloadNativeImages).toHaveBeenCalledWith(
      ['https://example.test/front.jpg'],
      expect.objectContaining({ destDir: expect.stringContaining('/test-platform/42') }),
    )
    expect(writeAuctionPhotoPipelineState).toHaveBeenCalledWith('test-platform', '42', {
      photosCheckedAt: expect.any(String),
      photoFailures: 0,
      photoPipelineVersion: expect.any(Number),
      photoAttempted: true,
    })
    expect(writeAuctionDetails).toHaveBeenCalledTimes(1)
  })

  it('retries the photo pipeline past MAX_PHOTO_FAILURES once the cooldown elapsed', async () => {
    const listing = { ...auction(), photoUrls: ['https://example.test/front.jpg'] }
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))
    vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
      ['test-platform:42', fetchState({
        photoFailures: 3,
        photoLastAttemptedAt: '2026-01-01T00:00:00.000Z',
      })],
    ]))

    await runEnrich({ country: 'de' })

    expect(downloadNativeImages).toHaveBeenCalled()
  })

  it('does not retry the photo pipeline within the cooldown window', async () => {
    const listing = { ...auction(), photoUrls: ['https://example.test/front.jpg'] }
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))
    vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
      ['test-platform:42', fetchState({
        photoFailures: 3,
        photoLastAttemptedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      })],
    ]))

    await runEnrich({ country: 'de' })

    expect(downloadNativeImages).not.toHaveBeenCalled()
  })

  it('keeps successfully downloaded native photos when document extraction fails', async () => {
    const attachment: Attachment = {
      kind: 'appraisal',
      label: 'Gutachten',
      filename: 'gutachten.pdf',
      sizeBytes: null,
      fileId: 'gutachten',
      proxyUrl: 'https://example.test/gutachten.pdf',
    }
    const listing = { ...auction(), photoUrls: ['https://example.test/front.jpg'], attachments: [attachment] }
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))
    vi.mocked(downloadNativeImages).mockResolvedValue(['abc123.jpg'])
    vi.mocked(extractDocumentPhotos).mockRejectedValue(new Error('pdfimages extraction failed'))

    await runEnrich({ country: 'de' })

    expect(writeAuctionDetails).toHaveBeenCalledWith(
      listing,
      expect.objectContaining({ photos: [expect.objectContaining({ file: 'abc123.jpg' })] }),
      expect.anything(),
    )
    expect(writeAuctionPhotoPipelineState).toHaveBeenCalledWith('test-platform', '42', {
      photosCheckedAt: null,
      photoFailures: 1,
      photoPipelineVersion: null,
      photoAttempted: true,
    })
  })
})

describe('runEnrich source rate limiting', () => {
  it('stops fetching a throttled platform and reports it once instead of once per auction', async () => {
    const enrichOne = vi.fn().mockRejectedValue(new SourceRateLimitedError('alo.bg rate limit: HTTP 429'))
    testPlatforms.push({ id: 'test-platform', enrichOne } as never)
    try {
      const listings = Array.from({ length: 30 }, (_, i) => ({ ...auction(), externalId: String(100 + i) }))
      vi.mocked(crawlAll).mockResolvedValue(crawlResult(listings))

      const outcome = await runEnrich({ country: 'de' })

      // Only the lanes already in flight when the first error landed still asked.
      expect(enrichOne.mock.calls.length).toBeLessThanOrEqual(8)
      expect(outcome.warning?.match(/pausiert \(Rate-Limit\)/g)).toHaveLength(1)
      expect(outcome.warning).not.toContain('Detailabruf test-platform:')
      // Nothing was stamped as fetched, so they all stay open for the next run.
      expect(outcome.result).toMatchObject({ archived: 0, deferred: 30 })
    } finally {
      testPlatforms.splice(0, testPlatforms.length)
    }
  })

  it('skips the per-item work of listings that only waited for the throttled detail fetch', async () => {
    const enrichOne = vi.fn().mockRejectedValue(new SourceRateLimitedError('alo.bg rate limit: HTTP 429'))
    testPlatforms.push({ id: 'test-platform', enrichOne } as never)
    try {
      const listings = Array.from({ length: 30 }, (_, i) => ({ ...auction(), externalId: String(100 + i) }))
      vi.mocked(crawlAll).mockResolvedValue(crawlResult(listings))

      await runEnrich({ country: 'de' })

      // Only the lanes already in flight claimed an item; none of them, nor
      // any later one, reached the record read and detail/photo writes.
      expect(vi.mocked(writeAuctionEnrichClaim).mock.calls.filter(([, , at]) => at != null).length).toBeLessThanOrEqual(8)
      expect(readAuctionRecord).not.toHaveBeenCalled()
      expect(writeAuctionPhotoPipelineState).not.toHaveBeenCalled()
      expect(upsertCurrentAuctions).not.toHaveBeenCalledWith([expect.anything()], expect.any(String))
    } finally {
      testPlatforms.splice(0, testPlatforms.length)
    }
  })

  it('still runs the photo work of an already detail-fetched listing of the throttled platform', async () => {
    const enrichOne = vi.fn().mockRejectedValue(new SourceRateLimitedError('alo.bg rate limit: HTTP 429'))
    testPlatforms.push({ id: 'test-platform', enrichOne } as never)
    try {
      const fresh = auction()
      const fetched = { ...auction(), externalId: '43' }
      vi.mocked(crawlAll).mockResolvedValue(crawlResult([fresh, fetched]))
      vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
        ['test-platform:43', fetchState({ externalId: '43' })],
      ]))

      const outcome = await runEnrich({ country: 'de' })

      expect(readAuctionRecord).toHaveBeenCalledTimes(1)
      expect(readAuctionRecord).toHaveBeenCalledWith('test-platform', '43')
      expect(downloadNativeImages).toHaveBeenCalledWith(['https://example.test/front.jpg'], expect.anything())
      expect(outcome.result).toMatchObject({ archived: 1, deferred: 1 })
    } finally {
      testPlatforms.splice(0, testPlatforms.length)
    }
  })
})

describe('runEnrich detail-dependent document and photo steps', () => {
  const appraisal: Attachment = {
    kind: 'appraisal',
    label: 'Gutachten',
    filename: 'gutachten.pdf',
    sizeBytes: null,
    fileId: 'gutachten',
    proxyUrl: 'https://example.test/gutachten.pdf',
  }

  afterEach(() => { testPlatforms.splice(0, testPlatforms.length) })

  it('leaves documents and photos unchecked when the first detail fetch failed', async () => {
    testPlatforms.push({ id: 'test-platform', enrichOne: vi.fn().mockRejectedValue(new Error('HTTP 503')) } as never)
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([auction()]))

    const outcome = await runEnrich({ country: 'de' })

    expect(outcome.warning).toContain('HTTP 503')
    // The list crawl's empty attachments must not become an empty archived
    // set or a "checked, no photos" marker that later blocks the real ones.
    expect(prepareLiveLlmDocuments).not.toHaveBeenCalled()
    expect(archiveDocumentSet).not.toHaveBeenCalled()
    expect(writeAuctionPhotoPipelineState).toHaveBeenCalledWith('test-platform', '42', expect.objectContaining({
      photosCheckedAt: null,
      photoAttempted: false,
    }))
  })

  it('works from the stored detail payload when only this run\'s re-fetch failed', async () => {
    testPlatforms.push({ id: 'test-platform', enrichOne: vi.fn().mockRejectedValue(new Error('HTTP 503')) } as never)
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([auction()]))
    vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
      ['test-platform:42', fetchState({ attachments: [appraisal] })],
    ]))

    await runEnrich({ country: 'de' })

    expect(prepareLiveLlmDocuments).toHaveBeenCalledWith([appraisal], expect.anything(), expect.any(String))
    expect(downloadNativeImages).toHaveBeenCalledWith(['https://example.test/front.jpg'], expect.anything())
  })

  it('archives the document set once the detail fetch delivered the attachments', async () => {
    const enrichOne = vi.fn(async (a: Auction) => { a.attachments = [appraisal] })
    testPlatforms.push({ id: 'test-platform', enrichOne } as never)
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([auction()]))

    await runEnrich({ country: 'de' })

    expect(prepareLiveLlmDocuments).toHaveBeenCalledWith([appraisal], expect.anything(), expect.any(String))
    expect(archiveDocumentSet).toHaveBeenCalled()
  })

  it('reports each step of an auction and forgets it when the run ends', async () => {
    const steps: string[] = []
    const note = () => { steps.push(...readAuctionActivity('de', 'crawl').active.map((item) => item.step)) }
    testPlatforms.push({ id: 'test-platform', enrichOne: vi.fn(async (a: Auction) => { note(); a.attachments = [appraisal] }) } as never)
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([{ ...auction(), photoUrls: ['https://example.test/front.jpg'] }]))
    vi.mocked(archiveDocumentSet).mockImplementationOnce(async () => { note(); return true as never })
    vi.mocked(downloadNativeImages).mockImplementationOnce(async () => { note(); return [] })
    vi.mocked(writeAuctionDetails).mockImplementationOnce(async () => { note(); return { version: 1, changed: true } })

    await runEnrich({ country: 'de' })

    expect(steps).toEqual(['detail', 'documents', 'photos', 'saving'])
    expect(readAuctionActivity('de', 'crawl', ['test-platform:42'])).toMatchObject({ running: false, active: [], states: { 'test-platform:42': 'done' } })
  })
})

describe('runEnrich concurrent extraction writes', () => {
  const rulesExtraction = {
    propertyType: null,
    landAreaSqm: null,
    livingAreaSqm: null,
    rooms: null,
    units: null,
    source: 'rules' as const,
    confidence: 'low' as const,
    at: '2026-08-01T10:00:00.000Z',
  }
  const llmExtraction = {
    ...rulesExtraction,
    propertyType: 'einfamilienhaus' as const,
    livingAreaSqm: 120,
    source: 'llm' as const,
    confidence: 'high' as const,
    llmAnalyzedAt: '2026-08-02T11:00:00.000Z',
  }

  it('builds the worker entry from the live record, not the run-start snapshot', async () => {
    const listing = auction()
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))
    // Snapshot has no extraction (so the auction is todo); reprocess stored
    // an LLM extraction while the run was working.
    vi.mocked(readAuctionRecord).mockResolvedValue(
      { auction: { ...listing, extraction: llmExtraction }, detailsId: 2, detailsVersion: 2, artifactVersionId: 5 },
    )

    await runEnrich({ country: 'de' })

    expect(writeAuctionDetails).toHaveBeenCalledWith(
      listing,
      expect.objectContaining({ source: 'llm', llmAnalyzedAt: llmExtraction.llmAnalyzedAt }),
      { artifactVersionId: 5, ownsPhotoSet: true },
    )
  })

  it('leaves the photo set unchecked when the worker could not store it', async () => {
    const listing = { ...auction(), photoUrls: ['https://example.test/front.jpg'] }
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))
    vi.mocked(downloadNativeImages).mockResolvedValue(['abc123.jpg'])
    vi.mocked(writeAuctionDetails).mockRejectedValueOnce(new Error('connection reset'))

    const outcome = await runEnrich({ country: 'de' })

    expect(outcome.warning).toContain('connection reset')
    // finalize writes the re-read (photo-less) record; a "checked" state here
    // would suppress the backfill that recovers the photos next run.
    expect(writeAuctionPhotoPipelineState).not.toHaveBeenCalled()
  })

  it('finalizes untouched listings with the re-read extraction, not the run-start snapshot', async () => {
    const listing = auction()
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([listing]))
    vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
      // No source photos: an empty gallery with known photo URLs would be due.
      ['test-platform:42', fetchState({ photosCheckedAt: '2026-08-01T10:00:00.000Z', photoPipelineVersion: 99, photoUrls: null })],
    ]))
    vi.mocked(iterateAuctionRecords).mockImplementation(async function* () {
      yield { auction: { ...listing, extraction: rulesExtraction }, detailsId: 1, detailsVersion: 1, artifactVersionId: 5 }
    })
    vi.mocked(readAuctionRecordMap)
      .mockResolvedValueOnce(new Map([
        ['test-platform:42', { auction: { ...listing, extraction: llmExtraction }, detailsId: 2, detailsVersion: 2, artifactVersionId: 5 }],
      ]))

    const outcome = await runEnrich({ country: 'de' })

    expect(outcome.result).toMatchObject({ todo: 0 })
    expect(writeAuctionDetails).toHaveBeenCalledTimes(1)
    expect(writeAuctionDetails).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ source: 'llm', llmAnalyzedAt: llmExtraction.llmAnalyzedAt }),
      { artifactVersionId: 5 },
    )
  })
})

describe('runEnrich scoped identity retry', () => {
  it('does not force again what a resumed forced run stored before the restart', async () => {
    const enrichOne = vi.fn()
    testPlatforms.push({ id: 'test-platform', enrichOne } as never)
    vi.mocked(crawlAll).mockResolvedValue(crawlResult([auction()]))
    vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
      ['test-platform:42', fetchState({
        detailFetchedAt: '2026-12-02T00:00:00.000Z', photosCheckedAt: '2026-12-02T00:00:00.000Z',
        photoPipelineVersion: 99, photoUrls: [],
      })],
    ]))
    vi.mocked(iterateAuctionRecords).mockImplementation(async function* () {
      const stored = { ...auction(), extraction: { source: 'rules', confidence: 'low', at: '2026-12-02T00:00:00.000Z' } }
      yield { auction: stored, detailsId: 1, detailsVersion: 1, artifactVersionId: null } as never
    })

    try {
      await runEnrich({ force: true, doneSince: '2026-12-01T00:00:00.000Z' })
      expect(enrichOne).not.toHaveBeenCalled()
      await runEnrich({ force: true, doneSince: '2026-12-03T00:00:00.000Z' })
      expect(enrichOne).toHaveBeenCalledTimes(1)
    } finally {
      testPlatforms.pop()
    }
  })

  it('skips the live crawl and force-reprocesses exactly the requested identity, bypassing finalizeEnrichPersistence', async () => {
    const listing = auction()
    vi.mocked(readAuctionRecordMap).mockResolvedValue(new Map([
      ['test-platform:42', { auction: listing, detailsId: 1, detailsVersion: 1, artifactVersionId: 5 }],
    ]))
    // Looks already-done (detailFetchedAt set) — without identities forcing
    // it, needsEnrich would skip it entirely.
    vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
      ['test-platform:42', fetchState({ detailFetchedAt: '2026-08-01T10:00:00.000Z' })],
    ]))

    const outcome = await runEnrich({ identities: [{ platform: 'test-platform', externalId: '42' }] })

    expect(crawlAll).not.toHaveBeenCalled()
    expect(archiveAuction).toHaveBeenCalledWith(listing, expect.any(String))
    expect(upsertCurrentAuctions).toHaveBeenCalledWith([listing], expect.any(String))
    // finalizeEnrichPersistence's country-wide bookkeeping doesn't apply to a
    // scoped retry — recordObservations would otherwise fire here too.
    expect(recordObservations).not.toHaveBeenCalled()
    expect(outcome.result).toMatchObject({ crawled: 1, archived: 1 })
  })

  it('replaces a stale cached photo set instead of merging into it on a forced single-auction retry', async () => {
    const listing = { ...auction(), attachments: [{
      kind: 'photo' as const,
      label: 'Foto',
      filename: 'foto.pdf',
      sizeBytes: null,
      fileId: 'foto',
      proxyUrl: 'https://example.test/foto.pdf',
    }] }
    const staleExtraction = {
      propertyType: null,
      landAreaSqm: null,
      livingAreaSqm: null,
      rooms: null,
      units: null,
      source: 'rules' as const,
      confidence: 'low' as const,
      at: '2026-08-01T10:00:00.000Z',
      photos: [{ file: 'stale-wrong-auction.jpg', category: 'sonstiges' as const, caption: null, isPropertyPhoto: true }],
    }
    vi.mocked(readAuctionRecordMap).mockResolvedValue(new Map([
      ['test-platform:42', { auction: { ...listing, extraction: staleExtraction }, detailsId: 1, detailsVersion: 1, artifactVersionId: 5 }],
    ]))
    // photoPipelineVersion already at the current target — without scopedForce
    // taken into account, rebuildingPhotoSet would stay false here.
    vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map([
      ['test-platform:42', fetchState({ detailFetchedAt: '2026-08-01T10:00:00.000Z', photosCheckedAt: '2026-08-01T10:00:00.000Z', photoPipelineVersion: 4 })],
    ]))
    vi.mocked(extractDocumentPhotos).mockResolvedValue(['freshly-correct.jpg'])

    await runEnrich({ identities: [{ platform: 'test-platform', externalId: '42' }] })

    expect(writeAuctionDetails).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ photos: [expect.objectContaining({ file: 'freshly-correct.jpg' })] }),
      expect.anything(),
    )
  })

  it('drops identities that no longer exist in the records map instead of throwing', async () => {
    vi.mocked(readAuctionRecordMap).mockResolvedValue(new Map())

    const outcome = await runEnrich({ identities: [{ platform: 'test-platform', externalId: 'gone' }] })

    expect(crawlAll).not.toHaveBeenCalled()
    expect(outcome.result).toMatchObject({ crawled: 0, archived: 0 })
  })
})

describe('runEnrichTask', () => {
  function blockCrawl(listing: Auction) {
    let release!: () => void
    const blocked = new Promise<void>((resolve) => { release = resolve })
    vi.mocked(crawlAll).mockImplementation(async () => {
      await blocked
      return crawlResult([listing])
    })
    return release
  }

  it('queues a scoped retry behind an active full run instead of aborting it', async () => {
    const listing = auction()
    const releaseCrawl = blockCrawl(listing)
    vi.mocked(readAuctionRecordMap).mockResolvedValue(new Map([
      ['test-platform:42', { auction: listing, detailsId: 1, detailsVersion: 1, artifactVersionId: 5 }],
    ]))

    const full = runEnrichTask({ country: 'de', trigger: 'manual' })
    await vi.waitFor(() => expect(crawlAll).toHaveBeenCalledTimes(1))
    const retry = runEnrichTask({ identities: [{ platform: 'test-platform', externalId: '42' }], trigger: 'manual' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(recordTaskRunStart).toHaveBeenCalledTimes(1)

    releaseCrawl()
    await expect(full).resolves.toMatchObject({ result: expect.objectContaining({ crawled: 1 }) })
    // The full run reached its finalize phase instead of being superseded.
    expect(recordObservations).toHaveBeenCalledTimes(1)
    await expect(retry).resolves.toMatchObject({ result: expect.objectContaining({ crawled: 1, archived: 1 }) })
    expect(recordTaskRunStart).toHaveBeenCalledTimes(2)
  })

  it('queues a scheduled run behind a manual run instead of dropping it', async () => {
    const releaseCrawl = blockCrawl(auction())

    const manual = runEnrichTask({ country: 'de', trigger: 'manual' })
    await vi.waitFor(() => expect(crawlAll).toHaveBeenCalledTimes(1))
    // The cron payload carries no trigger.
    const scheduled = runEnrichTask({})
    // A second tick while the first one waits adds nothing.
    await expect(runEnrichTask({})).resolves.toStrictEqual({})
    expect(crawlAll).toHaveBeenCalledTimes(1)

    releaseCrawl()
    await expect(manual).resolves.toMatchObject({ result: expect.objectContaining({ crawled: 1 }) })
    await expect(scheduled).resolves.toMatchObject({ result: expect.anything() })
    expect(crawlAll).toHaveBeenCalledTimes(2)
  })
})
