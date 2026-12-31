import { afterEach, describe, expect, it, vi } from 'vitest'
import { readAuctionActivity, trackAuctions, type AuctionTracker } from './auction-activity'

const ref = (externalId: string, country = 'hr') => ({ platform: 'hr-fina', externalId, country })
const runs: AuctionTracker[] = []
function track(...args: Parameters<typeof trackAuctions>): AuctionTracker {
  const tracker = trackAuctions(...args)
  runs.push(tracker)
  return tracker
}

// Ended runs linger for a while; step past that between tests.
afterEach(() => {
  for (const run of runs.splice(0)) run.end()
  vi.useFakeTimers({ now: Date.now() + 3_600_000 })
  readAuctionActivity('hr', 'llm')
  vi.useRealTimers()
})

describe('auction activity', () => {
  it('shows active auctions of the country and stage, and the state of the requested rows', () => {
    const run = track('llm', [ref('1'), ref('2'), ref('3'), ref('4'), ref('5', 'de')])
    run.step(ref('1'), 'llm', { title: 'Kuća', model: 'claude', rejections: 2 })
    run.finish(ref('2'), 'done')
    run.finish(ref('3'), 'unplanned')

    const keys = ['hr-fina:1', 'hr-fina:2', 'hr-fina:3', 'hr-fina:4', 'hr-fina:5', 'hr-fina:9']
    const activity = readAuctionActivity('hr', 'llm', keys)
    expect(activity.active).toMatchObject([{ externalId: '1', title: 'Kuća', step: 'llm', model: 'claude', rejections: 2 }])
    expect(activity.states).toEqual({ 'hr-fina:2': 'done', 'hr-fina:3': 'unplanned', 'hr-fina:4': 'waiting' })
    expect(readAuctionActivity('hr', 'crawl', keys)).toMatchObject({ running: false, active: [], states: {} })
  })

  it('keeps the title over later steps', () => {
    const run = track('llm', [ref('1')])
    run.step(ref('1'), 'documents', { title: 'Kuća' })
    run.step(ref('1'), 'saving')
    expect(readAuctionActivity('hr', 'llm').active).toMatchObject([{ title: 'Kuća', step: 'saving', model: null }])
  })

  it('puts a deferred auction back to waiting and shows one entry per auction', () => {
    const older = track('llm', [ref('1'), ref('2')])
    const newer = track('llm', [ref('1')])
    older.step(ref('1'), 'documents')
    newer.step(ref('1'), 'llm')
    older.step(ref('2'), 'reading')
    older.defer(ref('2'))

    const activity = readAuctionActivity('hr', 'llm', ['hr-fina:2'])
    expect(activity.active).toHaveLength(1)
    expect(activity.states).toEqual({ 'hr-fina:2': 'waiting' })
    expect(activity.running).toBe(true)
  })

  it('merges runs and keeps only the outcomes of a run that ended, for a while', () => {
    const first = track('llm', [ref('1'), ref('2')])
    const second = track('llm', [ref('1'), ref('2')])
    first.finish(ref('1'), 'failed')
    second.step(ref('2'), 'reading')

    const before = readAuctionActivity('hr', 'llm', ['hr-fina:1', 'hr-fina:2'])
    expect(before.states).toEqual({ 'hr-fina:1': 'failed' })
    expect(before.active).toHaveLength(1)

    first.end()
    second.end()
    const keys = ['hr-fina:1', 'hr-fina:2']
    expect(readAuctionActivity('hr', 'llm', keys)).toMatchObject({ running: false, active: [], states: { 'hr-fina:1': 'failed' } })

    vi.useFakeTimers({ now: Date.now() + 11 * 60_000 })
    expect(readAuctionActivity('hr', 'llm', keys).states).toEqual({})
    vi.useRealTimers()
  })
})
