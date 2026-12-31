import { describe, expect, it, vi } from 'vitest'
import { getPool } from './db'
import { readAuctionResult } from './auction-result-read'

vi.mock('./db', () => ({ getPool: vi.fn() }))

const stored = (rows: unknown[]) => {
  const query = vi.fn(async (_sql: string, _params: unknown[]) => ({ rows }))
  vi.mocked(getPool).mockReturnValue({ query } as never)
  return query
}

describe('readAuctionResult', () => {
  it('returns the stored outcome with a numeric price', async () => {
    const query = stored([{ outcome: 'sold', price: '2340.50', currency: 'EUR', rental: false, incl_extras: true, provisional: true, checked_at: new Date('2026-12-30T12:00:00Z') }])

    await expect(readAuctionResult('lt-x', '1')).resolves.toEqual({
      outcome: 'sold', price: 2340.5, currency: 'EUR', rental: false, inclExtras: true, provisional: true, checkedAt: '2026-12-30T12:00:00.000Z',
    })
    // Rows still open, or only postponed after a failed fetch, are no result.
    expect(query.mock.calls[0]![0]).toContain('outcome IS NOT NULL')
    // A result from before the auction's new date is no longer shown.
    expect(query.mock.calls[0]![0]).toContain('a.auction_date_iso <= r.checked_at')
  })

  it('keeps a missing price null, not 0', async () => {
    stored([{ outcome: 'no_bid', price: null, currency: 'EUR', rental: false, checked_at: new Date() }])
    await expect(readAuctionResult('lt-x', '1')).resolves.toMatchObject({ price: null })
  })

  it('is null without a row or a database', async () => {
    stored([])
    await expect(readAuctionResult('lt-x', '1')).resolves.toBeNull()
    vi.mocked(getPool).mockReturnValue(null)
    await expect(readAuctionResult('lt-x', '1')).resolves.toBeNull()
  })
})
