import { describe, expect, it, vi } from 'vitest'
import { getPool } from './db'
import { backlogFrom, readProcessingFigures, type SnapshotReading } from './dashboard-processing'

vi.mock('./db', () => ({ getPool: vi.fn() }))

const reading = (day: string, open: number, country = 'gr'): SnapshotReading => ({ country, kind: 'llm', day, open })

describe('backlogFrom', () => {
  it('estimates the remaining days while the backlog shrinks', () => {
    const rows = backlogFrom([reading('2026-12-24', 1000), reading('2026-12-30', 760), reading('2026-12-31', 700)], 7)
    expect(rows).toEqual([{ country: 'gr', kind: 'llm', open: 700, change: -300, etaDays: 17 }])
  })

  it('gives no estimate for a growing or new backlog and drops finished ones', () => {
    const rows = backlogFrom([
      reading('2026-12-30', 5), reading('2026-12-31', 9),
      reading('2026-12-31', 3, 'lt'),
      reading('2026-12-30', 0, 'ee'), reading('2026-12-31', 0, 'ee'),
      // More than a day without a reading: not current any more.
      reading('2026-12-29', 50, 'sk'),
    ], 1)
    expect(rows).toEqual([
      { country: 'gr', kind: 'llm', open: 9, change: 4, etaDays: null },
      { country: 'lt', kind: 'llm', open: 3, change: null, etaDays: null },
    ])
  })
})

describe('readProcessingFigures', () => {
  it('maps the queries and keeps the rest when one fails', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('task_run_errors')) throw new Error('boom')
      if (sql.includes('auction_fetch_state')) return { rows: [{ count: '12' }] }
      if (sql.includes('llm_usage_events')) return { rows: [{ provider: 'abacus-proxy', model: 'ROUTE_LLM', calls: '10', failed: '4', cost: null, unpriced: '6' }] }
      return { rows: [] }
    })
    vi.mocked(getPool).mockReturnValue({ query } as never)

    await expect(readProcessingFigures('7d')).resolves.toEqual({
      detailsFetched: 12,
      models: [{ provider: 'abacus-proxy', model: 'ROUTE_LLM', calls: 10, failed: 4, costUsd: null, unpricedCalls: 6 }],
      errors: null,
      backlog: [],
    })
    expect(query.mock.calls[0]?.[1]).toEqual([7])
  })
})
