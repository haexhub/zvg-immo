import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSourceRateLimited } from '~/server/utils/source-rate-limit'
import { fetchResult, parseBoeResult } from './result'

const boeState = vi.hoisted(() => ({ captchaCooldownUntil: 0, lastCaptchaAt: null as number | null }))
vi.mock('~/server/utils/boe-state', () => ({
  readBoeState: async () => ({ ...boeState }),
  writeBoeState: async () => {},
}))

const ID = 'SUB-XX-2026-1'
const ENDED = 'LA SUBASTA HA CONCLUIDO SU PERIODO DE PUJAS (se encuentra pendiente de finalización).'
const SUSPENDED = 'La subasta se encuentra temporalmente suspendida'
const NO_BIDS = '<div><p class="centrador">La subasta no ha recibido pujas.</p></div>'
const amount = (value: string) => `<div class="caja invisible"><p><strong class="destaca">${value}</strong></p></div>`
const single = (body: string) => `<h4>Puja máxima de la subasta</h4>${body}`
const lots = (...cells: string[]) =>
  `<h4>Pujas máximas</h4><table><tbody>${cells
    .map((cell, i) => `<tr><td headers="lote">${i + 1}</td><td headers="cantidad">${cell}</td></tr>`)
    .join('')}</tbody></table>`

/** Cut down to the parts the parser reads. */
const page = (notice: string | null, block: string, id = ID) => `<div id="contenido"><h2>Subasta ${id}</h2>
  <div class="caja gris aviso"><p><strong>ADVERTENCIA:</strong> la puja más alta ha sido pública.</p></div>
  ${notice ? `<div class="caja gris aviso"><p class="destaca"><strong>${notice}</strong></p></div>` : ''}
  <div id="idBloqueDatos8">${block}</div></div>`

const parse = (html: string) => parseBoeResult(html, ID)
const final = { state: 'final', currency: 'EUR', rental: false }

describe('parseBoeResult', () => {
  it('reads the highest bid of an ended auction without claiming an award', () => {
    expect(parse(page(ENDED, single(amount('8.578,50 &euro;'))))).toEqual({ ...final, outcome: 'highest_bid', price: 8578.5 })
  })

  it('reads the statement that nobody bid', () => {
    expect(parse(page(ENDED, single(NO_BIDS)))).toEqual({ ...final, outcome: 'no_bid', price: null })
  })

  it('takes the figure of lot 1, the lot whose data is stored', () => {
    expect(parse(page(ENDED, lots('23.990,40 €', '50.865,12 €')))).toEqual({ ...final, outcome: 'highest_bid', price: 23990.4 })
    expect(parse(page(ENDED, lots('Sin puja', '50.865,12 €')))).toEqual({ ...final, outcome: 'no_bid', price: null })
  })

  it('does not read bids of a suspended or running auction', () => {
    expect(parse(page(SUSPENDED, lots('Sin puja', 'Sin puja')))).toEqual({ state: 'pending' })
    expect(parse(page(null, '<h4>Pujas máximas actuales</h4>' + amount('10,00 €')))).toEqual({ state: 'pending' })
  })

  it('reads a cancellation', () => {
    expect(parse(page('La subasta ha sido cancelada', ''))).toEqual({ ...final, outcome: 'cancelled', price: null })
  })

  it.each([
    ['another auction', page(ENDED, single(amount('1,00 €')), 'SUB-XX-2026-2')],
    ['a page without a known state', page(null, single(amount('1,00 €')))],
    ['an unknown state', page('La subasta está en otro estado', single(amount('1,00 €')))],
    ['an ended auction without a figure or statement', page(ENDED, single('<div></div>'))],
    ['an unreadable figure', page(ENDED, single(amount('oculta')))],
    ['a lot table without lot 1', page(ENDED, '<table><tbody><tr><td headers="lote">2</td><td headers="cantidad">Sin puja</td></tr></tbody></table>')],
    ['the search form', '<div id="contenido"><h2>Búsqueda</h2></div>'],
  ])('throws on %s', (_name, html) => {
    expect(() => parse(html)).toThrow('BOE result')
  })
})

describe('fetchResult', () => {
  afterEach(() => vi.unstubAllGlobals())

  const ref = { externalId: ID, detailUrl: `https://subastas.boe.es/detalleSubasta.php?idSub=${ID}` }
  const respond = (body: string, status = 200) => {
    const fetch = vi.fn(async (_url: string) => new Response(body, { status }))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }
  const failure = () => fetchResult(ref).then(() => null, (err: unknown) => err)

  it('asks for the bids tab', async () => {
    const fetch = respond(page(ENDED, single(NO_BIDS)))
    await expect(fetchResult(ref)).resolves.toMatchObject({ outcome: 'no_bid' })
    expect(fetch.mock.calls[0]?.[0]).toBe(`${ref.detailUrl}&ver=5`)
  })

  it('reports 429 as rate limiting', async () => {
    respond('', 429)
    expect(isSourceRateLimited(await failure())).toBe(true)
  })

  // Last: the cooldown stays armed in the fetch module.
  it('arms the shared cooldown on a CAPTCHA and sends nothing more', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetch = respond('<div class="cajaCaptcha"></div>')
    expect(isSourceRateLimited(await failure())).toBe(true)
    expect(isSourceRateLimited(await failure())).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
