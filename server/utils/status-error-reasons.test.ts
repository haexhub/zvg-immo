import { afterEach, describe, expect, it, vi } from 'vitest'
import { getPool } from './db'

vi.mock('./db', () => ({ getPool: vi.fn() }))

const { readStatusErrorReasons, shortErrorReason, topReasonByCountry } = await import('./status-error-reasons')

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('shortErrorReason', () => {
  it('drops addresses, ids and numbers but keeps HTTP status codes', () => {
    expect(shortErrorReason('HTTP 404 for https://portal.example/detail?id=93411')).toBe('HTTP 404 for …')
    expect(shortErrorReason('Timeout after 30000ms (12 K 34/26)')).toBe('Timeout after …ms (… K …)')
    expect(shortErrorReason('job 0b8f7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b\n failed')).toBe('job … failed')
  })

  it('keeps names that contain digits and shortens long messages', () => {
    expect(shortErrorReason('gemini-2.5-flash: quota')).toBe('gemini-2.5-flash: quota')
    expect(shortErrorReason('x'.repeat(500))).toHaveLength(161)
  })
})

describe('topReasonByCountry', () => {
  it('adds up messages that differ only in what was dropped', () => {
    expect(topReasonByCountry([
      { country: 'de', message: 'Ungültige Antwort', count: 2 },
      { country: 'de', message: 'HTTP 503 https://a.example/1', count: 1 },
      { country: 'de', message: 'HTTP 503 https://a.example/2', count: 2 },
      { country: 'fr', message: '  ', count: 9 },
    ])).toEqual({ de: { message: 'HTTP 503 …', count: 3 } })
  })
})

describe('readStatusErrorReasons', () => {
  it('reads both steps and converts the counts', async () => {
    const query = vi.fn(async (sql: string) => ({
      rows: [{ country: 'de', message: sql.includes('llm_usage_events') ? 'Antwort unvollständig' : 'HTTP 404', count: '4' }],
    }))
    vi.mocked(getPool).mockReturnValue({ query } as never)
    await expect(readStatusErrorReasons()).resolves.toEqual({
      crawl: { de: { message: 'HTTP 404', count: 4 } },
      llm: { de: { message: 'Antwort unvollständig', count: 4 } },
    })
  })

  it('keeps the reasons of one step when the other query fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('llm_usage_events')) throw new Error('boom')
      return { rows: [{ country: 'de', message: 'HTTP 404', count: '1' }] }
    })
    vi.mocked(getPool).mockReturnValue({ query } as never)
    await expect(readStatusErrorReasons()).resolves.toEqual({ crawl: { de: { message: 'HTTP 404', count: 1 } }, llm: {} })
  })

  it('returns nothing without a database', async () => {
    vi.mocked(getPool).mockReturnValue(null)
    await expect(readStatusErrorReasons()).resolves.toEqual({ crawl: {}, llm: {} })
  })
})
