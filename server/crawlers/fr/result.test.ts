import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseFrResult } from './result'

// Synthetic pages, cut down to the markup the parser reads.
function lot(heading: string): string {
  return `<section class="AddressBlock"><div class="Lot">
    <div class="FirstSousLot SousLot"><h2>Un appartement</h2><p>de 40 m²</p></div>
    <h3>${heading}</h3><h4>(Mise à prix : 50 000 €)</h4></div></section>`
}

function page(headings: string[], id = '12345', date = '2027-03-04T14:00:00'): string {
  return `<div class="AdContent"><p class="Number">${id}</p>
    <p class="Date"><time datetime="${date}">jeudi 4 mars 2027 à 14h</time></p>
    ${headings.map(lot).join('')}
    <div class="Trusts"><div class="Trust"><h3>Maître Exemple, Avocat</h3></div></div></div>`
}

const REF = { externalId: '12345', detailUrl: 'https://www.licitor.com/annonce/x/12345.html', day: '2027-03-04' }
const final = { state: 'final', currency: 'EUR', rental: false } as const
const later = new Date('2027-05-01T00:00:00Z')

describe('parseFrResult', () => {
  it.each([
    ['an award', 'Adjudication : 308 000 €', { ...final, outcome: 'awarded', price: 308000 }],
    ['an award with no-break spaces and cents', 'Adjudication&nbsp;: 1&#8239;234,50&nbsp;€', { ...final, outcome: 'awarded', price: 1234.5 }],
    ['no bid at the hearing', 'Carence d\'enchères', { ...final, outcome: 'no_bid_hearing', price: null }],
    ['a sale nobody asked for', 'Vente non requise', { ...final, outcome: 'cancelled', price: null }],
    ['a postponed hearing', 'Report audience au 24/06/2027', { state: 'pending' }],
    ['an unknown result', 'Résultat d\'adjudication inconnu', { state: 'pending' }],
    ['a hearing with nothing stated yet', 'Mise à prix : 50 000 €', { state: 'pending' }],
  ])('reads %s', (_name, heading, expected) => {
    expect(parseFrResult(page([heading]), REF, later)).toEqual(expected)
  })

  it('keeps an award provisional while a higher offer (surenchère) may be filed', () => {
    expect(parseFrResult(page(['Adjudication : 308 000 €']), REF, new Date('2027-03-06T00:00:00Z'))).toEqual({
      ...final, outcome: 'awarded', price: 308000, recheckAt: new Date('2027-03-18T00:00:00Z'),
    })
  })

  it('states no price for an ad of several lots', () => {
    const html = page(['Adjudication : 5 550 €', 'Adjudication : 51 500 €'])
    expect(parseFrResult(html, REF, later)).toEqual({ state: 'pending' })
    expect(parseFrResult(page(['Adjudication : 5 550 €', 'Carence d\'enchères']), REF, later)).toEqual({ state: 'pending' })
  })

  it('reads several lots that all ended without a bid', () => {
    const html = page(['Carence d\'enchères', 'Carence d\'enchères'])
    expect(parseFrResult(html, REF, later)).toEqual({ ...final, outcome: 'no_bid_hearing', price: null })
  })

  it('does not take the result of another hearing date', () => {
    const html = page(['Adjudication : 308 000 €'], '12345', '2027-06-24T14:00:00')
    expect(parseFrResult(html, REF, later)).toEqual({ state: 'pending' })
  })

  it.each([
    ['another ad', page(['Adjudication : 1 000 €'], '99999')],
    ['a page without a lot', page([])],
    ['a challenge page', '<html><title>Just a moment...</title></html>'],
    ['unfamiliar wording', page(['Vente suspendue'])],
    ['an amount followed by more text', page(['Adjudication : 1 000 € après surenchère'])],
  ])('throws on %s', (_name, html) => {
    expect(() => parseFrResult(html, REF, later)).toThrow('licitor.com result')
  })
})

describe('fetchResult', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the stored ad page', async () => {
    const fetch = vi.fn(async () => new Response(page(['Carence d\'enchères'])))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchResult(REF)).resolves.toMatchObject({ outcome: 'no_bid_hearing' })
    expect(fetch).toHaveBeenCalledWith(REF.detailUrl, expect.anything())
  })

  it('tells a rate limit from a broken page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })))
    await expect(fetchResult(REF)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })

  it('throws on an HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    await expect(fetchResult(REF)).rejects.toThrow('HTTP 404')
  })
})
