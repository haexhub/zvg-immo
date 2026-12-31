import { describe, expect, it, vi } from 'vitest'
import { readServerFigures } from './dashboard-server'

vi.mock('./host-metrics', () => ({
  readHostMetrics: vi.fn(async () => ({ disk: { total: 200, used: 150 }, memory: null, swap: null, load: null })),
}))
vi.mock('./operations-status', () => ({
  getAppRuntimeStatus: vi.fn(async () => ({ recentStarts: ['2026-12-31T10:00:00Z', '2026-12-29T10:00:00Z'] })),
}))
vi.mock('./ops-samples', () => ({
  readLatestOpsSample: vi.fn(async () => { throw new Error('no table') }),
  readDiskHistory: vi.fn(async () => [
    { at: Date.parse('2026-12-30T01:00:00Z'), used: 100 },
    { at: Date.parse('2026-12-30T23:00:00Z'), used: 120 },
  ]),
}))

describe('readServerFigures', () => {
  it('counts restarts of the last day and keeps one history point per day', async () => {
    const figures = await readServerFigures(Date.parse('2026-12-31T12:00:00Z'))
    expect(figures).toMatchObject({
      restarts24h: 1,
      sample: null,
      history: [{ day: '2026-12-30', used: 120 }],
      daysUntilFull: null,
    })
  })
})
