import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { rebuildAutomaticAuctionRelationships } from '~/server/utils/auction-relationships'
import { readAuctionRecordsByKeys } from '~/server/utils/auction-record'
import { upsertCurrentAuctions } from '~/server/utils/current-auctions'
import { recordObservations } from '~/server/utils/history'
import { writeAuctionCrawlFetchState } from '~/server/utils/auction-fetch-state'
import { writeAuctionDetails } from '~/server/utils/auction-details'
import { finalizeEnrichPersistence } from './enrich-persistence'

vi.mock('~/server/utils/auction-relationships', () => ({ rebuildAutomaticAuctionRelationships: vi.fn() }))
vi.mock('~/server/utils/auction-record', () => ({ readAuctionRecordsByKeys: vi.fn() }))
vi.mock('~/server/utils/current-auctions', () => ({ upsertCurrentAuctions: vi.fn() }))
vi.mock('~/server/utils/history', () => ({ recordObservations: vi.fn() }))
vi.mock('~/server/utils/auction-fetch-state', () => ({ writeAuctionCrawlFetchState: vi.fn() }))
vi.mock('~/server/utils/auction-details', () => ({ writeAuctionDetails: vi.fn() }))
vi.mock('~/server/utils/verkehrswert-cache', () => ({
  cacheKey: (platform: string, id: string) => `${platform}:${id}`,
  readVerkehrswertCache: vi.fn(async () => ({})),
}))

const readTimeout = () => new Error('Query read timeout')

async function finalize(signal?: AbortSignal, count = 1, detailFetchedAt?: string) {
  const auctions = Array.from({ length: count }, (_, i) => (
    { platform: 'kip', externalId: String(i + 1), country: 'de', attachments: [], description: null, detailFetchedAt } as unknown as Auction
  ))
  const pushRunError = vi.fn()
  const done = finalizeEnrichPersistence({
    result: { auctions, errors: [] } as unknown as Parameters<typeof finalizeEnrichPersistence>[0]['result'],
    persistedDetails: new Map(),
    capturedAt: '2026-12-26T18:30:00.000Z',
    at: '2026-12-26T18:31:00.000Z',
    pushRunError,
    signal,
  })
  const outcome = done.then(() => null, (err: Error) => err)
  await vi.runAllTimersAsync()
  return { error: await outcome, pushRunError }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(readAuctionRecordsByKeys).mockResolvedValue(new Map())
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('finalizeEnrichPersistence', () => {
  it('repeats a step once after a read timeout and reports nothing when that succeeds', async () => {
    vi.mocked(recordObservations).mockRejectedValueOnce(readTimeout())

    const { error, pushRunError } = await finalize()

    expect(error).toBeNull()
    expect(recordObservations).toHaveBeenCalledTimes(2)
    expect(pushRunError).not.toHaveBeenCalled()
  })

  it('names a step that keeps timing out and still runs the steps after it', async () => {
    vi.mocked(writeAuctionCrawlFetchState).mockRejectedValue(readTimeout())

    const { error, pushRunError } = await finalize()

    expect(error).toBeNull()
    expect(writeAuctionCrawlFetchState).toHaveBeenCalledTimes(2)
    expect(pushRunError).toHaveBeenCalledExactlyOnceWith('finalize', 'Abschluss-Schritt „Abrufstatus“ fehlgeschlagen: Query read timeout')
    expect(writeAuctionDetails).toHaveBeenCalledOnce()
    expect(recordObservations).toHaveBeenCalledOnce()
    expect(upsertCurrentAuctions).toHaveBeenCalledOnce()
    expect(rebuildAutomaticAuctionRelationships).toHaveBeenCalledExactlyOnceWith(['de'])
  })

  it('does not repeat a step after any other error, and keeps the old links when the projection is incomplete', async () => {
    vi.mocked(upsertCurrentAuctions).mockRejectedValue(new Error('duplicate key'))

    const { pushRunError } = await finalize()

    expect(upsertCurrentAuctions).toHaveBeenCalledOnce()
    expect(pushRunError).toHaveBeenCalledOnce()
    expect(rebuildAutomaticAuctionRelationships).not.toHaveBeenCalled()
  })

  it('repeats only the projection chunk that timed out', async () => {
    vi.mocked(upsertCurrentAuctions).mockResolvedValueOnce(undefined).mockRejectedValueOnce(readTimeout())

    const { pushRunError } = await finalize(undefined, 501)

    expect(vi.mocked(upsertCurrentAuctions).mock.calls.map(([chunk]) => chunk.length)).toEqual([500, 1, 1])
    expect(pushRunError).not.toHaveBeenCalled()
    expect(rebuildAutomaticAuctionRelationships).toHaveBeenCalledOnce()
  })

  it('writes no unmerged auctions when the stored records cannot be read', async () => {
    vi.mocked(readAuctionRecordsByKeys).mockRejectedValue(readTimeout())

    const { error, pushRunError } = await finalize()

    expect(error).toBeNull()
    expect(readAuctionRecordsByKeys).toHaveBeenCalledTimes(2)
    expect(pushRunError).toHaveBeenCalledOnce()
    expect(writeAuctionCrawlFetchState).not.toHaveBeenCalled()
    expect(writeAuctionDetails).not.toHaveBeenCalled()
    expect(recordObservations).not.toHaveBeenCalled()
    expect(upsertCurrentAuctions).not.toHaveBeenCalled()
    expect(rebuildAutomaticAuctionRelationships).toHaveBeenCalledOnce()
  })

  it('stops writing details after three timeouts in a row so a stuck database cannot hold the run for hours', async () => {
    vi.mocked(writeAuctionDetails)
      .mockRejectedValueOnce(readTimeout())
      .mockRejectedValueOnce(readTimeout())
      .mockResolvedValueOnce(null)
      .mockRejectedValue(new Error('Failed query: insert', { cause: readTimeout() }))

    const { error, pushRunError } = await finalize(undefined, 10)

    expect(error).toBeNull()
    expect(writeAuctionDetails).toHaveBeenCalledTimes(6)
    expect(pushRunError).toHaveBeenCalledWith('finalize', 'Abschluss-Schritt „Auktionsdetails“ nach 3 Timeouts in Folge abgebrochen')
    expect(recordObservations).toHaveBeenCalledOnce()
  })

  it('records a detail fetch only for auctions whose details are stored', async () => {
    vi.mocked(writeAuctionDetails).mockRejectedValueOnce(new Error('duplicate key'))

    await finalize(undefined, 2, '2026-12-26T18:00:00.000Z')

    expect(vi.mocked(writeAuctionCrawlFetchState).mock.calls[0]![0].map((a) => a.detailFetchedAt))
      .toEqual([undefined, '2026-12-26T18:00:00.000Z'])
  })

  it('lets an abort end the run instead of reporting it as a failed step', async () => {
    const controller = new AbortController()
    vi.mocked(recordObservations).mockImplementation(async () => {
      controller.abort(new Error('superseded'))
      throw readTimeout()
    })

    const { error, pushRunError } = await finalize(controller.signal)

    expect(error?.message).toBe('superseded')
    expect(recordObservations).toHaveBeenCalledOnce()
    expect(pushRunError).not.toHaveBeenCalled()
    expect(rebuildAutomaticAuctionRelationships).not.toHaveBeenCalled()
  })
})
