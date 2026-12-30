import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchResult, parseHrRound } from './result'

const ID = '57266'
const final = { state: 'final', currency: 'EUR', rental: false }

function round(statusNdmt: number, trenutnaCijena: number | null = 0, noBids = false, idNdmt: number | null = 57266) {
  return JSON.stringify({ idNdmt, trenutnaCijena, noBids, statusNdmt })
}

describe('parseHrRound', () => {
  it.each([2, 10])('reports the highest bid of an ended round (status %i) as awarded, never as sold', (status) => {
    expect(parseHrRound(round(status, 1032400), ID)).toEqual({ ...final, outcome: 'awarded', price: 1032400 })
  })

  it('reports no bid only when the register says the ended round had none', () => {
    expect(parseHrRound(round(2, 0, true), ID)).toEqual({ ...final, outcome: 'no_bid', price: null })
    expect(parseHrRound(round(2, 0, false), ID)).toEqual({ state: 'pending' })
  })

  it.each([6, 7, 8, 9])('reports cancelled for a stopped or postponed round (status %i), whatever bid it shows', (status) => {
    expect(parseHrRound(round(status, 500), ID)).toEqual({ ...final, outcome: 'cancelled', price: null })
  })

  it.each([1, 3, 20, 99])('waits on a round that has not ended (status %i)', (status) => {
    expect(parseHrRound(round(status, 500), ID)).toEqual({ state: 'pending' })
  })

  it.each([
    ['an unknown round', round(0, null, false, null)],
    ['another round', round(2, 500, false, 60001)],
    ['a session error', 'sessionExpired'],
    ['an ended round without a price', round(2, null)],
  ])('throws on %s', (_, body) => {
    expect(() => parseHrRound(body, ID)).toThrow(/ponip\.fina\.hr result/)
  })
})

describe('fetchResult', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** Answers like the register: the status only with the cookie of a session page. */
  function stubRegister() {
    const register = { session: 0, sessionsOpened: 0 }
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/pregled/nadmetanja-u-tijeku')) {
        register.session = ++register.sessionsOpened
        return new Response('<html>', { headers: [['Set-Cookie', `JSESSIONID=${register.session}; Path=/; HttpOnly`], ['Set-Cookie', 'TS01=x; Path=/']] })
      }
      const cookie = (init.headers as Record<string, string>).Cookie
      return cookie === `JSESSIONID=${register.session}; TS01=x`
        ? new Response(round(2, 500))
        : new Response('sessionExpired', { status: 409 })
    }))
    return register
  }

  it('opens one session, reuses it and renews it once it expired', async () => {
    const register = stubRegister()
    const awarded = { ...final, outcome: 'awarded', price: 500 }

    expect(await fetchResult({ externalId: ID })).toEqual(awarded)
    expect(await fetchResult({ externalId: ID })).toEqual(awarded)
    expect(register.sessionsOpened).toBe(1)

    register.session = -1
    expect(await fetchResult({ externalId: ID })).toEqual(awarded)
    expect(register.sessionsOpened).toBe(2)
  })
})
