import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSourceRateLimited } from '~/server/utils/source-rate-limit'
import { fetchResult, parseAvResult } from './result'

interface Page {
  title?: string
  description?: string
  startingBid?: string
  /** "Adjudication :" line of the left column. */
  adjudication?: string
  /** Headline amount, as in "Adjugé à 141 000,00 €". */
  awarded?: string
  /** A higher offer was filed after the hearing. */
  overbid?: boolean
  /** The "Vente" paragraph: the hearing date, or a status instead of it. */
  sale?: string
}

const URL_OF = 'https://avoventes.fr/enchere/appartement-a-testville'

/** Markup mirrors the live avoventes.fr lot page, cut to what the parser reads. */
function page({ title = 'Appartement à Testville', description = 'Un appartement (lot 37).', startingBid = '70 000,00 €', adjudication, awarded, overbid, sale = '18 décembre 2026 à 15h00' }: Page = {}): string {
  return `
<link rel="canonical" href="${URL_OF}">
<h1 class="text-color mt-3">${title}</h1>
<!-- Information vente enchères -->
<div class="card card-body bg-light mb-4"><div class="row">
  <div class="col-12 mb-3"><strong>Mise à prix : <br><span class="text-secondary text-22">${startingBid} </span></strong></div>
  <div class="col-12 col-sm-6 border-right">
    <div class="my-2"><strong>Frais prélables :</strong> <br> 7 601,24 € <br></div>
    <div class="my-2">
      ${adjudication ? `<strong>Adjudication :</strong> <br>${adjudication}` : ''}
      ${awarded ? `<h2 class="mb-3"><br>Adjugé à ${awarded}</h2>` : ''}
      ${overbid ? '<span class="font-bold">Surenchere déposée : Une nouvelle date de vente sera fixée ultérieurement</span>' : ''}
      <p><strong>Consignation :</strong> <br> 7 000,00 €</p>
    </div>
  </div>
  <div class="col-12 col-sm-6"><p class="mt-3"><strong>Vente </strong><br>
    ${sale}
  </p></div>
</div></div>
<div class="font-light mb-4">${description}</div>`
}

const ref = { externalId: 'appartement-a-testville', detailUrl: URL_OF, day: '2026-12-18' }
const later = new Date('2027-03-01T00:00:00Z')
const parse = (p: Page, now = later) => parseAvResult(page(p), ref, now)
const final = { state: 'final', currency: 'EUR', rental: false }

describe('parseAvResult', () => {
  it('reads the awarded price', () => {
    expect(parse({ awarded: '141 000,00 €' })).toEqual({ ...final, outcome: 'awarded', price: 141000 })
  })

  it('keeps the price provisional while a surenchère may be filed', () => {
    const result = parse({ awarded: '141 000,00 €' }, new Date('2026-12-20T00:00:00Z'))
    expect(result).toMatchObject({ outcome: 'awarded', recheckAt: new Date('2027-01-01T00:00:00Z') })
  })

  it.each(['2026-12-20T00:00:00Z', '2027-03-01T00:00:00Z'])('keeps an overbid price provisional (checked %s)', (checked) => {
    // The starting price is already the raised one of the new sale.
    const result = parse({ awarded: '68 000,00 €', startingBid: '74 800,00 €', overbid: true, title: 'Surenchère : une maison' }, new Date(checked))
    expect(result).toEqual({ ...final, outcome: 'awarded', price: 68000, recheckAt: new Date(Date.parse(checked) + 14 * 86_400_000) })
  })

  it('accepts a price below the starting price (the judge may allow lowering it)', () => {
    expect(parse({ awarded: '40 000,00 €' })).toMatchObject({ outcome: 'awarded', price: 40000 })
  })

  it('reads a hearing without bids', () => {
    expect(parse({ adjudication: 'ENCHÈRES DÉSERTES' })).toEqual({ ...final, outcome: 'no_bid_hearing', price: null })
  })

  it('reads no bids when the creditor is named buyer at the starting price', () => {
    expect(parse({ adjudication: 'ENCHÈRES DÉSERTES', awarded: '70 000,00 €' })).toEqual({ ...final, outcome: 'no_bid_hearing', price: null })
  })

  it.each(['Vente non requise', 'Vente retirée'])('reads "%s" as cancelled', (sale) => {
    expect(parse({ sale })).toEqual({ ...final, outcome: 'cancelled', price: null })
  })

  it('waits when the sale was postponed', () => {
    expect(parse({ adjudication: 'VENTE REPORTÉE', sale: 'Vente reportée' })).toEqual({ state: 'pending' })
  })

  it('waits when the page states nothing yet', () => {
    expect(parse({})).toEqual({ state: 'pending' })
  })

  it.each([
    ['another hearing date', { awarded: '141 000,00 €', sale: '15 janvier 2027 à 14h00' }],
    ['an unknown status', { sale: 'Vente suspendue' }],
    ['an unknown adjudication line', { adjudication: 'EN DÉLIBÉRÉ' }],
    ['an unknown headline', { awarded: 'un prix non communiqué' }],
    ['no bids next to a higher price', { adjudication: 'ENCHÈRES DÉSERTES', awarded: '90 000,00 €' }],
    ['a price next to a withdrawn sale', { awarded: '90 000,00 €', sale: 'Vente retirée' }],
    ['a price for an ad selling several lots', { awarded: '90 000,00 €', title: 'En deux lots : un appartement et un garage' }],
    ['no bids for an ad selling several lots', { adjudication: 'ENCHÈRES DÉSERTES', description: 'Vente en 2 lots' }],
    ['a surenchère sale below its starting price', { awarded: '60 000,00 €', title: 'Vente sur surenchère d’un appartement' }],
  ] satisfies [string, Page][])('cannot read %s', (_name, p) => {
    expect(() => parse(p)).toThrow('avoventes.fr result')
  })

  it('does not take copropriété lots for sale lots', () => {
    const description = 'Les biens sont répartis en deux lots de copropriété.'
    expect(parse({ awarded: '90 000,00 €', description })).toMatchObject({ outcome: 'awarded' })
  })

  it('rejects a page that is not the ad of the auction', () => {
    expect(() => parseAvResult('<html><body>Maintenance</body></html>', ref)).toThrow('not the ad page')
    expect(() => parseAvResult(page(), { ...ref, externalId: 'autre-bien' })).toThrow('not the ad page')
  })
})

describe('fetchResult', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the stored lot page', async () => {
    const fetch = vi.fn(async () => new Response(page({ adjudication: 'ENCHÈRES DÉSERTES' })))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchResult(ref)).resolves.toMatchObject({ outcome: 'no_bid_hearing' })
    expect(fetch).toHaveBeenCalledWith(URL_OF, expect.anything())
  })

  it('reports rate limiting as such', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })))
    expect(isSourceRateLimited(await fetchResult(ref).catch((e: unknown) => e))).toBe(true)
  })

  it('throws on another HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    await expect(fetchResult(ref)).rejects.toThrow('HTTP 404')
  })
})
