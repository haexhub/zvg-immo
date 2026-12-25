import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import type { ClampedExtraction } from '../utils/extract/llm-clamp'
import { downloadBlob, listDistinctCaptures } from '../utils/storage-download'
import { getPool } from '../utils/db'
import { readAuctionRecordMap } from '../utils/auction-record'
import { readAuctionFetchStates } from '../utils/auction-fetch-state'
import { readArtifactProcessingState } from '../utils/artifact-version-state'
import { readExtractionChainStrategy, readExtractionLlmConfigChain } from '../utils/extract/llm-task-config'
import { getLlmConcurrency, readLlmExecutionMode } from '../utils/app-settings'
import { extractByLlm } from '../utils/extract/llm'
import { prepareArchivedLlmDocuments } from '../utils/extract/llm-documents'
import { writeAuctionDetails } from '../utils/auction-details'

vi.mock('../utils/storage-download', () => ({
  listDistinctCaptures: vi.fn(),
  downloadBlob: vi.fn(),
  readDocumentSet: vi.fn(async () => null),
}))
vi.mock('../utils/db', () => ({ getPool: vi.fn() }))
vi.mock('../utils/auction-record', () => {
  const readAuctionRecordMap = vi.fn()
  return {
    readAuctionRecordMap,
    // reprocess-run reads records per candidate chunk; serve it from the map each test prepares.
    createCandidateRecordLoader: () => ({
      get: async (platform: string, externalId: string) => (await readAuctionRecordMap()).get(`${platform}:${externalId}`),
    }),
  }
})
vi.mock('../utils/auction-fetch-state', () => ({
  readAuctionFetchStates: vi.fn(),
  writeAuctionLlmClaim: vi.fn(),
  writeAuctionLlmPipelineState: vi.fn(),
}))
vi.mock('../utils/artifact-version-state', () => ({
  hasUnparsedArtifactVersion: vi.fn((state) => state.latest != null && state.latest.id !== state.parsedArtifactVersionId),
  readArtifactProcessingState: vi.fn(),
}))
vi.mock('../utils/extract/llm-task-config', () => ({
  MAX_LLM_FAILURES: 3,
  LLM_FAILURE_RETRY_COOLDOWN_HOURS: 24,
  readExtractionChainStrategy: vi.fn(),
  readExtractionLlmConfigChain: vi.fn(),
}))
vi.mock('../utils/app-settings', () => ({ MAX_LLM_CONCURRENCY: 8, readLlmExecutionMode: vi.fn(), getLlmMaxPerRun: vi.fn(async () => null), getLlmConcurrency: vi.fn(async () => null) }))
vi.mock('../utils/extract/llm-batch', () => ({
  isLlmBatchPending: vi.fn(() => false),
  isLlmBatchProviderBroken: vi.fn(async () => false),
  submitLlmBatch: vi.fn(),
  supportsLlmBatch: vi.fn((config) => config != null),
  supportsNativeBatchDocuments: vi.fn(() => false),
  batchSupportsMultimodal: vi.fn((config) => config?.provider !== 'openrouter'),
}))
vi.mock('../utils/extract/llm', () => ({
  extractByLlm: vi.fn(),
}))
vi.mock('../utils/extract/provider-recovery', () => ({ waitForProviderRecovery: vi.fn(async () => false) }))
vi.mock('../utils/extract/llm-errors', () => ({
  isConnectionLostError: vi.fn(() => false),
  isDailyQuotaError: vi.fn(() => false),
  isLlmProviderError: vi.fn(() => false),
  isLlmProviderUnavailable: vi.fn(() => false),
  isRateLimitError: vi.fn(() => false),
  isTransientRequestError: vi.fn(() => false),
}))
vi.mock('../utils/extract/llm-documents', () => ({
  prepareArchivedLlmDocuments: vi.fn(async (_auction, opts) => ({
    input: {},
    documentSetItems: [],
    documentSetComplete: true,
    artifactVersionId: opts.artifactVersionId,
  })),
}))
vi.mock('../utils/auction-details', () => ({ writeAuctionDetails: vi.fn() }))
vi.mock('../utils/current-auctions', () => ({ upsertCurrentAuctions: vi.fn() }))
vi.mock('../crawlers/registry', () => ({
  ensureEnabledCountriesLoaded: vi.fn(),
  getEnabledCountryCodes: vi.fn(() => ['de']),
  isCountryEnabled: vi.fn(() => true),
}))
vi.mock('../utils/task-runs', () => ({
  recordTaskRunStart: vi.fn(),
  recordTaskRunEnd: vi.fn(),
  recordTaskRunProgress: vi.fn(),
}))
vi.mock('../utils/task-run-errors', () => ({
  recordTaskRunError: vi.fn(),
}))
vi.mock('../utils/llm-usage', () => ({
  recordLlmUsage: vi.fn(),
}))
vi.mock('../utils/automatic-task-gate', () => ({ isAutomaticLlmEnabled: vi.fn(async () => true) }))

vi.stubGlobal('defineTask', (definition: unknown) => definition)

const { runReprocess } = await import('./reprocess')

function auction(): Auction {
  return {
    platform: 'zvg-portal',
    country: 'de',
    region: 'Berlin',
    externalId: '7265',
    caseNumber: '12 K 34/26',
    authority: 'AG Berlin',
    title: 'Einfamilienhaus',
    address: null,
    marketValueEur: null,
    marketValueText: null,
    auctionDateIso: null,
    auctionDateText: null,
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    pdfUrlUpstream: null,
    detailUrl: null,
    detailUrlUpstream: null,
    attachments: [],
    description: 'Wohnflaeche 120 m2, Grundstueck 500 m2.',
    photoCount: 0,
    thumbnailUrl: null,
  }
}

beforeEach(() => {
  vi.mocked(readAuctionFetchStates).mockResolvedValue(new Map())
  vi.mocked(readArtifactProcessingState).mockResolvedValue({ latest: null, parsedArtifactVersionId: null })
  vi.mocked(readExtractionLlmConfigChain).mockResolvedValue([{
    baseUrl: 'https://api.example.test', apiKey: 'secret', model: 'vision-model', provider: 'gemini-native',
  }])
  vi.mocked(readExtractionChainStrategy).mockResolvedValue('fallback')
  vi.mocked(readLlmExecutionMode).mockResolvedValue('sync')
  vi.mocked(listDistinctCaptures).mockResolvedValue([{ contentHash: 'auction-hash', sourceUrl: null, capturedAt: '2026-08-02T10:00:00.000Z' }])
  vi.mocked(downloadBlob).mockImplementation(async () => Buffer.from(JSON.stringify(auction())))
  vi.mocked(writeAuctionDetails).mockResolvedValue({ version: 3, changed: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('runReprocess map-reduce budget', () => {
  it('retries a map-reduce candidate in the second pass when its platform share is one call', async () => {
    const rows = ['zvg-portal', 'kip', 'agi'].map((platform) => ({ platform, external_id: '1', country: 'de' }))
    vi.mocked(getPool).mockReturnValue({ query: vi.fn(async () => ({ rows })) } as never)
    vi.mocked(readAuctionRecordMap).mockResolvedValue(new Map(rows.map((r) => [`${r.platform}:${r.external_id}`, {
      auction: { ...auction(), platform: r.platform, externalId: r.external_id },
      detailsId: 7,
      detailsVersion: 2,
      artifactVersionId: null,
    }])))
    // ceil(3 / 3 platforms) = 1 call each, but one group plus the reduce is two.
    vi.stubGlobal('useRuntimeConfig', () => ({ extractLlm: { maxPerRun: '3' } }))
    vi.mocked(getLlmConcurrency).mockResolvedValue(1)
    vi.mocked(prepareArchivedLlmDocuments).mockImplementation(async (_auction, opts) => ({
      input: { documentSummaryInputs: [{ label: 'Gutachten', parts: { pdfText: 'Gutachten', pdfPageImages: null, pdfBytes: null } }] },
      documentSetItems: [],
      documentSetComplete: true,
      artifactVersionId: opts.artifactVersionId,
    }) as never)
    vi.mocked(extractByLlm).mockImplementation(async (_input, _config, opts) => {
      opts?.onProviderAttempt?.()
      return { documentSummary: 'summary', photoCuration: [], ruleCheck: null } as unknown as ClampedExtraction
    })

    const result = await runReprocess({ country: 'de' })

    expect(result).toMatchObject({ candidates: 3, processed: 1, llmCalls: 2 })
  })
})
