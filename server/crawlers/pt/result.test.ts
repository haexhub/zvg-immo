import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetch } from 'undici'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parsePtResult } from './result'
import { PT_BASE } from './constants'

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof import('undici')>()),
  fetch: vi.fn(),
}))
// The limiter would wait out the 429 below before handing it on.
vi.mock('~/server/utils/host-limiter', () => ({ hostLimiter: { wrap: <T>(f: T) => f } }))

const REF = { externalId: '1001', referencia: 'NP1000012026' }

function body(overrides: Record<string, unknown> = {}) {
  return {
    item: {
      id: 1001,
      referencia: 'NP1000012026',
      cancelado: false,
      iniciado: true,
      terminado: true,
      lanceAtual: 90000,
      valorMinimo: 85000,
      ...overrides,
    },
  }
}

const final = { state: 'final', currency: 'EUR', rental: false } as const

describe('parsePtResult', () => {
  it.each([
    ['above the minimum value', { lanceAtual: 90000 }, { ...final, outcome: 'awarded', price: 90000 }],
    ['exactly the minimum value', { lanceAtual: 85000 }, { ...final, outcome: 'awarded', price: 85000 }],
    ['below the minimum value', { lanceAtual: 84999.99 }, { ...final, outcome: 'bid_not_sold', price: 84999.99 }],
    ['no bid', { lanceAtual: 0 }, { ...final, outcome: 'no_bid', price: null }],
    ['cancelled', { cancelado: true }, { ...final, outcome: 'cancelled', price: null }],
    ['cancelled before its end', { cancelado: true, terminado: false }, { ...final, outcome: 'cancelled', price: null }],
    ['still running', { terminado: false }, { state: 'pending' }],
    ['running without a bid', { terminado: false, lanceAtual: 0 }, { state: 'pending' }],
  ])('reads %s', (_name, overrides, expected) => {
    expect(parsePtResult(body(overrides), REF)).toEqual(expected)
  })

  it.each([
    ['another id', body({ id: 1002 })],
    ['another referencia', body({ referencia: 'NP1000022026' })],
    ['an error answer', { errors: true, errorsList: [{ code: 'nullResultEvento_GET' }] }],
    ['no body', null],
    ['a missing cancellation flag', body({ cancelado: undefined })],
    ['a missing end flag', body({ terminado: undefined })],
    ['a missing bid', body({ lanceAtual: null })],
    ['a negative bid', body({ lanceAtual: -1 })],
    ['a bid without a minimum value', body({ valorMinimo: 0 })],
  ])('throws on %s', (_name, input) => {
    expect(() => parsePtResult(input, REF)).toThrow(/e-leiloes\.pt result/)
  })
})

describe('fetchResult', () => {
  const ref = { externalId: '1001', detailUrl: `${PT_BASE}/evento/NP1000012026` }

  afterEach(() => {
    vi.mocked(fetch).mockReset()
  })

  it('asks for the referencia of the stored detail page', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json(body()) as never)
    await expect(fetchResult(ref)).resolves.toMatchObject({ outcome: 'awarded' })
    expect(String(vi.mocked(fetch).mock.calls[0]![0])).toBe(`${PT_BASE}/api/Eventos/NP1000012026`)
  })

  it('reports rate limiting as such', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('', { status: 429 }) as never)
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })

  // The answer for a removed or unknown event.
  it('throws on HTTP 400', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ errors: true }, { status: 400 }) as never)
    await expect(fetchResult(ref)).rejects.toThrow('HTTP 400')
  })

  it('does not quote an unreadable answer', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('<html>secret') as never)
    await expect(fetchResult(ref)).rejects.toThrow(/^e-leiloes\.pt result: unreadable response$/)
  })

  it('does not ask without a referencia', async () => {
    await expect(fetchResult({ externalId: '1001', detailUrl: PT_BASE })).rejects.toThrow('no referencia')
    expect(fetch).not.toHaveBeenCalled()
  })
})
