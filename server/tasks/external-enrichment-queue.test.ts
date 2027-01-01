import { describe, expect, it, vi } from 'vitest'
import { readAuctionRecord } from '~/server/utils/auction-record'
import { runExternalEnrichmentTask } from '~/server/utils/tasks/external-enrichment-task'

vi.mock('~/server/utils/auction-record', async () => (await import('~/test-support/external-enrichment')).auctionRecordMock())
vi.mock('~/server/utils/geocode', () => ({ geocodeAddress: vi.fn() }))
vi.mock('~/server/utils/external-data/location-enrichment', async () => (await import('~/test-support/external-enrichment')).locationEnrichmentMock())
vi.mock('~/server/utils/db', () => ({ getPool: vi.fn(() => null) }))

describe('manual external enrichment runs', () => {
  it('wait for each other instead of superseding the earlier run', async () => {
    let releaseFirst!: () => void
    const gate = new Promise<void>((resolve) => { releaseFirst = resolve })
    const started: string[] = []
    vi.mocked(readAuctionRecord).mockImplementation(async (_platform, externalId) => {
      started.push(externalId)
      if (externalId === '1') await gate
      return null
    })
    const run = (externalId: string) => runExternalEnrichmentTask({
      platform: 'zvg', externalId, trigger: 'manual', marketAdapters: [], hazardAdapters: [], locationContextAdapters: [],
    })

    const first = run('1')
    await vi.waitFor(() => expect(started).toEqual(['1']))
    const second = run('2')
    expect(started).toEqual(['1'])
    releaseFirst()

    await expect(first).resolves.toHaveProperty('result')
    await expect(second).resolves.toHaveProperty('result')
    expect(started).toEqual(['1', '2'])
  })
})
