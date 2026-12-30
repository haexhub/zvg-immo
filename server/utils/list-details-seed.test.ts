import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { writeAuctionDetails } from './auction-details'
import { seedListDetails } from './list-details-seed'

const execute = vi.hoisted(() => vi.fn())

vi.mock('./db', () => ({ getDb: vi.fn(() => ({ execute })) }))
vi.mock('./auction-details', () => ({ writeAuctionDetails: vi.fn() }))
vi.mock('~/server/crawlers/registry', () => ({
  platforms: [{ id: 'list-only' }, { id: 'with-detail', enrichOne: vi.fn() }],
}))

const auction = (platform: string, externalId: string) => ({ platform, externalId }) as Auction
const written = () => vi.mocked(writeAuctionDetails).mock.calls.map(([a]) => a.externalId)

beforeEach(() => {
  vi.clearAllMocks()
  execute.mockResolvedValue({ rows: [] })
})

describe('seedListDetails', () => {
  it('writes only auctions that have no version yet', async () => {
    execute.mockResolvedValue({ rows: [{ platform: 'list-only', external_id: '1' }] })

    await seedListDetails([auction('list-only', '1'), auction('list-only', '2')])

    expect(written()).toEqual(['2'])
    expect(writeAuctionDetails).toHaveBeenCalledWith(expect.anything(), null, { onlyFirst: true })
  })

  it('leaves platforms with a detail step to enrich', async () => {
    await seedListDetails([auction('with-detail', '1'), auction('list-only', '2')])

    expect(written()).toEqual(['2'])
  })

  it('carries on after a failed write', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(writeAuctionDetails).mockRejectedValueOnce(new Error('timeout'))

    await seedListDetails([auction('list-only', '1'), auction('list-only', '2')])

    expect(written()).toEqual(['1', '2'])
  })

  it('stops when the task is aborted', async () => {
    const abort = new AbortController()
    abort.abort()

    await expect(seedListDetails([auction('list-only', '1')], abort.signal)).rejects.toThrow()
    expect(writeAuctionDetails).not.toHaveBeenCalled()
  })
})
