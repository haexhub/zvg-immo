import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FetchedResult } from '~/types/auction-result'
import { getPool } from '~/server/utils/db'
import { SourcePageGoneError } from '~/server/utils/source-page-gone'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'

const registry = vi.hoisted(() => ({
  platforms: [] as Array<{ id: string; country: string; fetchResult?: (ref: unknown) => Promise<unknown> }>,
  countries: ['lt', 'lv'],
}))

vi.mock('~/server/utils/db', () => ({ getPool: vi.fn() }))
vi.mock('~/server/crawlers/registry', () => ({
  platforms: registry.platforms,
  ensureEnabledCountriesLoaded: vi.fn(async () => registry.countries),
}))

const { RESULTS_PER_RUN, nextStep, runResults } = await import('./results-run')

const NOW = new Date('2026-12-30T12:00:00.000Z')
const pending: FetchedResult = { state: 'pending' }
const sold: FetchedResult = { state: 'final', outcome: 'sold', price: 2340.5, currency: 'EUR', rental: false }

let rows: Record<string, Array<{ external_id: string; detail_url_upstream: string; attempts: number; failures: number }>>
let writes: Array<{ sql: string; params: unknown[] }>
const query = vi.fn(async (sql: string, params: unknown[]) => {
  if (sql.trimStart().startsWith('SELECT')) return { rows: rows[params[0] as string] ?? [] }
  writes.push({ sql, params })
  return { rows: [] }
})

const candidate = (id: string, attempts = 0, failures = 0) => ({ external_id: id, detail_url_upstream: `https://x.test/${id}`, attempts, failures })
const run = (signal = new AbortController().signal) => runResults(signal)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.mocked(getPool).mockReturnValue({ query } as never)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  registry.platforms.length = 0
  registry.countries = ['lt', 'lv']
  rows = {}
  writes = []
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  query.mockClear()
})

describe('nextStep', () => {
  it.each([[1, 6], [2, 24], [3, 72], [4, 168], [5, 336]])('rechecks pending try %i after %i h', (attempts, hours) => {
    expect(nextStep(pending, attempts, NOW)).toEqual({
      outcome: null, price: null, currency: null, rental: false, inclExtras: false, provisional: false,
      nextCheckAt: new Date(NOW.getTime() + hours * 3_600_000),
    })
  })

  it('shows a provisional result now and looks again when the source says', () => {
    const recheckAt = new Date('2027-01-27T00:00:00.000Z')
    expect(nextStep({ ...sold, recheckAt } as FetchedResult, 9, NOW))
      .toMatchObject({ outcome: 'sold', price: 2340.5, provisional: true, nextCheckAt: recheckAt })
    expect(nextStep(sold, 1, NOW)).toMatchObject({ provisional: false, nextCheckAt: null })
  })

  it('gives up as unknown on the sixth pending try', () => {
    expect(nextStep(pending, 6, NOW)).toEqual({ outcome: 'unknown', price: null, currency: null, rental: false, inclExtras: false, provisional: false, nextCheckAt: null })
  })

  it('keeps a final result and schedules nothing', () => {
    expect(nextStep({ ...sold, rental: true }, 1, NOW))
      .toEqual({ outcome: 'sold', price: 2340.5, currency: 'EUR', rental: true, inclExtras: false, provisional: false, nextCheckAt: null })
  })
})

describe('runResults', () => {
  it('stores a final result with its price, currency and rental flag', async () => {
    const fetchResult = vi.fn(async () => sold)
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult })
    rows['lt-x'] = [candidate('1', 2, 13)]

    await run()

    expect(fetchResult).toHaveBeenCalledWith({ externalId: '1', detailUrl: 'https://x.test/1' })
    expect(writes).toHaveLength(1)
    // The trailing literal resets the consecutive failures.
    expect(writes[0]!.sql).toContain('failures = 0')
    expect(writes[0]!.params).toEqual(['lt-x', '1', 'sold', 2340.5, 'EUR', false, false, 3, NOW, null, false])
  })

  it('counts a pending try and schedules the next one', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => pending })
    rows['lt-x'] = [candidate('1')]

    await run()

    expect(writes[0]!.params).toEqual(['lt-x', '1', null, null, null, false, false, 1, NOW, new Date('2026-12-30T18:00:00.000Z'), false])
  })

  it('pushes a failed fetch back a day without a try or an outcome, and goes on', async () => {
    const fetchResult = vi.fn(async ({ externalId }: { externalId: string }) => {
      if (externalId === 'gone') throw new Error('not a lot page')
      return sold
    })
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: fetchResult as never })
    rows['lt-x'] = [candidate('gone', 2), candidate('2')]

    const { result } = await run()

    const [failed, ok] = writes
    // A new row starts with 0 tries; an existing one keeps its count.
    expect(failed!.sql).toContain('VALUES ($1, $2, 0, $3, $4, $5)')
    expect(failed!.sql).not.toMatch(/attempts\s*=/)
    expect(failed!.params).toEqual(['lt-x', 'gone', 1, NOW, new Date('2026-12-31T12:00:00.000Z')])
    expect(ok!.params[1]).toBe('2')
    expect(result).toEqual({ checked: 1, failed: 1 })
  })

  it.each([
    [12, new Date('2026-12-31T12:00:00.000Z')],
    // A whole portal can be broken for weeks: rarer, but never dropped.
    [13, new Date('2027-01-29T12:00:00.000Z')],
    [40, new Date('2027-01-29T12:00:00.000Z')],
  ])('after %i earlier failures schedules %s', async (failures, nextCheckAt) => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => { throw new Error('HTTP 404') } })
    rows['lt-x'] = [candidate('gone', 0, failures)]

    await run()

    expect(writes[0]!.sql).not.toContain('outcome = ')
    expect(writes[0]!.params).toEqual(['lt-x', 'gone', failures + 1, NOW, nextCheckAt])
  })

  const gone = async () => { throw new SourcePageGoneError('HTTP 404') }

  it('gives a removed page up as unknown on its fifth failure in a row', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: gone })
    rows['lt-x'] = [candidate('gone', 0, 4)]

    await run()

    expect(writes[0]!.sql).toContain("outcome = 'unknown'")
    expect(writes[0]!.params).toEqual(['lt-x', 'gone', 5, NOW])
  })

  it.each([
    ['an earlier failure', candidate('gone', 0, 3)],
    ['a shown provisional result', { ...candidate('gone', 1, 9), provisional: true }],
  ])('only postpones a removed page with %s', async (_name, row) => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: gone })
    rows['lt-x'] = [row]

    await run()

    expect(writes[0]!.sql).not.toContain("'unknown'")
    expect(writes[0]!.params[4]).toEqual(new Date('2026-12-31T12:00:00.000Z'))
  })

  it('keeps the flag of a price that includes VAT or extra charges', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => ({ ...sold, inclExtras: true }) })
    rows['lt-x'] = [candidate('1')]

    await run()

    expect(writes[0]!.params.slice(5, 7)).toEqual([false, true])
  })

  it('leaves the rest of a rate-limiting platform alone, without writing', async () => {
    const limited = vi.fn(async () => { throw new SourceRateLimitedError('stop') })
    registry.platforms.push(
      { id: 'lt-x', country: 'lt', fetchResult: limited },
      { id: 'lv-x', country: 'lv', fetchResult: async () => sold },
    )
    rows = { 'lt-x': [candidate('1'), candidate('2')], 'lv-x': [candidate('3')] }

    await run()

    expect(limited).toHaveBeenCalledOnce()
    expect(writes.map((w) => w.params[1])).toEqual(['3'])
  })

  it('asks only platforms that read results and whose country is enabled', async () => {
    const paused = vi.fn(async () => sold)
    registry.countries = ['lt']
    registry.platforms.push(
      { id: 'lt-x', country: 'lt', fetchResult: async () => sold },
      { id: 'lv-x', country: 'lv', fetchResult: paused },
      { id: 'lt-none', country: 'lt' },
    )

    await run()

    expect(query.mock.calls.map(([, params]) => params)).toEqual([['lt-x', RESULTS_PER_RUN]])
    expect(paused).not.toHaveBeenCalled()
  })

  it('asks for fewer candidates where a platform sets its own limit', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => sold, resultsPerRun: 40 } as never)

    await run()

    expect(query.mock.calls[0]![1]).toEqual(['lt-x', 40])
  })

  it('selects ended auctions that are due, cancelled ones included', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => sold })

    await run()

    const [sql] = query.mock.calls[0]!
    expect(sql).toContain("a.auction_date_iso < now() - interval '1 day'")
    expect(sql).toContain('r.platform IS NULL OR r.next_check_at <= now() OR a.auction_date_iso > r.checked_at')
    // Set up again after the last look: the old tries do not count.
    expect(sql).toContain('CASE WHEN a.auction_date_iso > r.checked_at THEN 0')
    // A withdrawn auction has a result too: 'cancelled'.
    expect(sql).not.toContain('a.cancelled')
  })

  it('stops when the run is aborted', async () => {
    const controller = new AbortController()
    const fetchResult = vi.fn(async () => {
      controller.abort()
      return sold
    })
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult })
    rows['lt-x'] = [candidate('1'), candidate('2')]

    await expect(run(controller.signal)).rejects.toThrow()
    expect(fetchResult).toHaveBeenCalledOnce()
  })

  it('does nothing without a database', async () => {
    vi.mocked(getPool).mockReturnValue(null)
    await expect(run()).resolves.toEqual({ result: { checked: 0, failed: 0 } })
  })
})

describe('runResults on a provisional row', () => {
  const provisional = { ...candidate('p', 1), provisional: true }

  it('keeps the shown result when the source states nothing new, and only reschedules', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => pending })
    rows['lt-x'] = [provisional]

    await run()

    expect(writes).toHaveLength(1)
    expect(writes[0]!.sql).not.toMatch(/outcome|price|provisional|checked_at/)
    expect(writes[0]!.params).toEqual(['lt-x', 'p', 2, new Date(NOW.getTime() + 24 * 3_600_000)])
  })

  it('stops asking after the last try, still without touching the result', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => pending })
    rows['lt-x'] = [{ ...provisional, attempts: 5 }]

    await run()

    expect(writes[0]!.sql).not.toContain('outcome')
    expect(writes[0]!.params).toEqual(['lt-x', 'p', 6, null])
  })

  it('replaces it with a new result', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => sold })
    rows['lt-x'] = [provisional]

    await run()

    expect(writes[0]!.sql).toContain('provisional = EXCLUDED.provisional')
    expect(writes[0]!.params).toContain('sold')
  })

  it('keeps the date of the result when a fetch fails, so it is neither lost nor made newer', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => { throw new Error('HTTP 410') } })
    rows['lt-x'] = [provisional]

    await run()

    expect(writes[0]!.sql).not.toMatch(/(outcome|price|provisional) = /)
    expect(writes[0]!.sql).toContain('checked_at = CASE WHEN auction_results.outcome IS NULL THEN EXCLUDED.checked_at ELSE auction_results.checked_at END')
  })

  it('drops the result of an earlier date when the fetch for the new one fails', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => { throw new Error('HTTP 410') } })
    rows['lt-x'] = [{ ...candidate('m'), moved: true } as never]

    await run()

    expect(writes).toHaveLength(2)
    expect(writes[0]!.sql).toContain('outcome = NULL')
    expect(writes[0]!.params).toEqual(['lt-x', 'm'])
    expect(writes[1]!.params).toEqual(['lt-x', 'm', 1, NOW, new Date('2026-12-31T12:00:00.000Z')])
  })

  it('starts counting tries anew for a provisional result', async () => {
    const recheckAt = new Date('2027-01-27T00:00:00.000Z')
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => ({ ...sold, recheckAt }) })
    rows['lt-x'] = [candidate('1', 5)]

    await run()

    expect(writes[0]!.params[7]).toBe(0)
  })

  it('does not count a result from before a new date as one to keep', async () => {
    registry.platforms.push({ id: 'lt-x', country: 'lt', fetchResult: async () => pending })

    await run()

    expect(query.mock.calls[0]![0]).toContain('WHEN a.auction_date_iso > r.checked_at THEN false ELSE r.provisional')
  })
})

describe('runResults references', () => {
  it('hands the crawler what it needs to find a notice published elsewhere', async () => {
    const fetchResult = vi.fn(async () => pending)
    registry.platforms.push({ id: 'at', country: 'lt', fetchResult })
    rows.at = [{ ...candidate('a'), day: '2026-12-09', region: 'Wien', authority: 'BG Hietzing', case_number: '012 4 E 9/26h', title: 'Top 1', address: '1130 Wien', description: null } as never]
    await run()
    expect(fetchResult).toHaveBeenCalledWith({
      externalId: 'a', detailUrl: 'https://x.test/a', day: '2026-12-09', region: 'Wien',
      authority: 'BG Hietzing', caseNumber: '012 4 E 9/26h', title: 'Top 1', address: '1130 Wien', description: null,
    })
  })
})
