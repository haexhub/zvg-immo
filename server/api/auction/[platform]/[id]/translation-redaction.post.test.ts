import { afterEach, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import type { Auction } from '~/types/auction'
import { auctionTranslationContentHash } from '~/server/utils/auction-translation'
import { readAuctionTranslation } from '~/server/utils/content-translation'

vi.mock('h3', () => ({ setResponseHeader: vi.fn(), setResponseStatus: vi.fn() }))
vi.mock('~/server/utils/auction-record', () => ({ readAuctionRecord: vi.fn(async () => ({ auction: AUCTION, detailsVersion: 1 })) }))
vi.mock('~/server/utils/db', () => ({ getPool: vi.fn(() => ({}) as Pool) }))
vi.mock('~/server/utils/content-translation', () => ({
  readAuctionTranslation: vi.fn(),
  claimAuctionTranslation: vi.fn(),
  completeAuctionTranslation: vi.fn(),
  failAuctionTranslation: vi.fn(),
  readContentTranslation: vi.fn(async () => null),
  writeContentTranslation: vi.fn(),
}))
vi.mock('~/server/utils/extract/text-llm', () => ({ callTranslationLlm: vi.fn() }))

const AUCTION: Auction = {
  platform: 'se-kronofogden',
  country: 'se',
  region: 'Gävleborg',
  externalId: '101738',
  caseNumber: 'F-3020-25',
  authority: 'Kronofogden',
  title: 'Bostadsrätt',
  address: null,
  marketValueEur: null,
  marketValueText: null,
  auctionDateIso: null,
  auctionDateText: null,
  cancelled: false,
  sourceUpdatedIso: null,
  pdfUrl: null,
  detailUrl: null,
  pdfUrlUpstream: null,
  detailUrlUpstream: null,
  attachments: [],
  description: 'Storlek: 5 rum',
  photoCount: 0,
  thumbnailUrl: null,
}

afterEach(() => vi.unstubAllGlobals())

it('redacts a person whose role only became recognizable through the translation', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getQuery', () => ({ lang: 'de' }))
  vi.stubGlobal('getRequestHeader', () => undefined)
  vi.stubGlobal('useRuntimeConfig', () => ({ trustForwardedFor: '0', extractLlm: {} }))
  vi.mocked(readAuctionTranslation).mockResolvedValue({
    contentHash: auctionTranslationContentHash(AUCTION),
    status: 'completed',
    errorMessage: null,
    failedConfig: null,
    claimStale: false,
    retryDue: true,
    title: 'Wohnung',
    address: null,
    description: 'Schuldner Jan Kowalski',
    documentSummary: null,
    extractionTexts: { biddingNotes: 'debtor Jan Kowalski', renovationNotes: null, floor: null, heating: null, insights: null, planningNotes: null },
  })
  const handler = (await import('./translation.post')).default as unknown as (event: unknown) => Promise<unknown>

  const response = await handler({
    context: { params: { platform: 'se-kronofogden', id: '101738' } },
    node: { req: { socket: { remoteAddress: '127.0.0.1' } } },
  })

  expect(JSON.stringify(response)).not.toContain('Kowalski')
  expect(response).toMatchObject({ title: 'Wohnung', translated: true })
})
