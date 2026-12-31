import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchResult, parseAgiResult } from './result'

const ref = { externalId: '1001', detailUrl: 'https://www.astegiudiziarie.it/vendita-x/1001', day: '2026-10-06' }
const final = { state: 'final', currency: 'EUR', rental: false }

function lot(id: number, extra: Record<string, unknown> = {}) {
  return { idLotto: 1001, dataUdienza: '2026-10-06T11:00:00', esito: { ID: id }, ...extra }
}

describe('parseAgiResult', () => {
  it('reads an award with its price, never as sold', () => {
    expect(parseAgiResult([lot(1, { prezzoAggiudicazione: 18200 })], ref)).toEqual({ ...final, outcome: 'awarded', price: 18200 })
  })

  it('keeps an award without a stated price', () => {
    expect(parseAgiResult([lot(1)], ref)).toEqual({ ...final, outcome: 'awarded', price: null })
  })

  it.each([
    [8, 'no_bid'],
    [2, 'not_sold'],
    [4, 'cancelled'],
    [5, 'cancelled'],
    [10, 'cancelled'],
  ])('reads esito %i as %s', (id, outcome) => {
    expect(parseAgiResult([lot(id)], ref)).toEqual({ ...final, outcome, price: null })
  })

  it.each([0, 3])('waits on esito %i', (id) => {
    expect(parseAgiResult([lot(id)], ref)).toEqual({ state: 'pending' })
  })

  it('waits when the lot states another sale date', () => {
    const moved = lot(8, { dataUdienza: '2026-12-01T11:00:00' })
    expect(parseAgiResult([moved], ref)).toEqual({ state: 'pending' })
  })

  it('takes the sale date the crawler stores, before the hearing date', () => {
    const online = lot(8, { dataFineGara: '2026-10-09T10:00:00' })
    expect(parseAgiResult([online], { ...ref, day: '2026-10-09' })).toMatchObject({ outcome: 'no_bid' })
  })

  it.each([
    ['no lot', []],
    ['another lot', [{ ...lot(8), idLotto: 1002 }]],
    ['not a list', { message: 'error' }],
    ['no esito', [{ idLotto: 1001 }]],
    ['an unknown esito', [lot(99)]],
  ])('throws on %s', (_name, body) => {
    expect(() => parseAgiResult(body, ref)).toThrow('astegiudiziarie.it result')
  })
})

describe('fetchResult', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks for the one stored lot in one request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([lot(8)])))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchResult(ref)).resolves.toMatchObject({ outcome: 'no_bid' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]![0]).toBe('https://webapi.astegiudiziarie.it/api/search/Data')
    expect(fetchMock.mock.calls[0]![1].body).toBe('[1001]')
  })

  it('reports a rate limit as such', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })))
    await expect(fetchResult(ref)).rejects.toMatchObject({ name: 'SourceRateLimitedError' })
  })

  it('does not quote an unreadable body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>secret</html>')))
    await expect(fetchResult(ref)).rejects.toThrow(/^astegiudiziarie\.it result: unreadable response$/)
  })
})
