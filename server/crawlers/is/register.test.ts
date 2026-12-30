import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractByRules } from '~/server/utils/extract/rules'
import { fetchAllListings } from './list'

const HEADER = 'FASTNUM;UTGDAG;FASTEIGNAMAT;FASTEIGNAMAT_GILDANDI;BYGGAR;EINFLM;LOD_FLM;LOD_FLMEIN;TEGUND'

function lot(lotId: string, lotName: string) {
  return {
    office: 'Sýslumaðurinn á Vesturlandi', location: 'Akranes', auctionType: 'Byrjun uppboðs',
    lotType: 'Fasteign', lotName, lotId, lotItems: null, auctionDate: '1/13/2027, 12:00:00 AM',
    auctionTime: '10:00', petitioners: null, respondent: null, publishText: null, auctionTakesPlaceAt: null,
  }
}

/** The register is Latin-1; chunks of 7 bytes split lines and fields. */
function registerResponse(rows: string[]): Response {
  const bytes = Buffer.from([HEADER, ...rows].join('\r\n') + '\r\n', 'latin1')
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(new Uint8Array(bytes.subarray(i, i + 7)))
      controller.close()
    },
  }))
}

async function crawl(lots: ReturnType<typeof lot>[], register: () => Response) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url.endsWith('.csv') ? register() : Response.json({ data: { getSyslumennAuctions: lots } }),
  ))
  return (await fetchAllListings('is-syslumenn')).auctions
}

const rules = (a: { title: string | null; description: string | null }) => extractByRules(a)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('sýslumenn register facts', () => {
  it('adds type, size, year and valuation from the latest register row', async () => {
    const [a] = await crawl([lot('2225899', 'Berjarimi 36')], () => registerResponse([
      '2225899;2024-04-10 00:00:00.0;57700;63450;1996;86.6;6566;m²;Fjölbýli',
      '2225899;2010-01-01 00:00:00.0;20000;63450;1995;80;6566;m²;Fjölbýli',
      '9999999;2024-01-01 00:00:00.0;1;1;1900;1;1;m²;Einbýli',
    ]))

    expect(a!.sourceLivingAreaSqm).toBe(86.6)
    expect(a!.sourceLandAreaSqm).toBeUndefined()
    expect(a).toMatchObject({
      marketValueEur: null, marketValue: 63_450_000, currency: 'ISK', marketValueText: '63.450.000 ISK',
    })
    expect(a!.description).toContain('Amtlicher Immobilienwert (fasteignamat, kein Gutachtenwert): 63.450.000 ISK')
    expect(a!.description).toContain('HMS')
    expect(rules(a!)).toMatchObject({ propertyType: 'eigentumswohnung', yearBuilt: 1996 })
  })

  it('takes the plot area only for detached houses and no living area for commercial units', async () => {
    const [house, shop] = await crawl([lot('1', 'Hús 1'), lot('2', 'Búð 2')], () => registerResponse([
      '1;2022-08-31 00:00:00.0;53550;89350;1908;239.4;566;m²;Einbýli',
      '2;2016-07-15 00:00:00.0;16100;46350;1977;124.5;2562;m²;Atvinnuhúsnæði',
    ]))

    expect(house).toMatchObject({ sourceLivingAreaSqm: 239.4, sourceLandAreaSqm: 566 })
    expect(shop!.sourceLivingAreaSqm).toBeUndefined()
    expect(rules(shop!).livingAreaSqm).toBeNull()
  })

  it('converts plots given in hectares and drops plots without a unit', async () => {
    const [farm, unknown] = await crawl([lot('1', 'Tunga 2'), lot('2', 'Tunga 3')], () => registerResponse([
      '1;2022-01-01 00:00:00.0;1000;1000;1960;150;56.2;ha;Einbýli',
      '2;2022-01-01 00:00:00.0;1000;1000;1960;150;56.2;;Einbýli',
    ]))

    expect(farm!.sourceLandAreaSqm).toBe(562000)
    expect(unknown!.sourceLandAreaSqm).toBeUndefined()
  })

  it('classifies a holiday home as a house', async () => {
    const [a] = await crawl([lot('1', 'Hús 1')], () => registerResponse([
      '1;2022-01-01 00:00:00.0;1000;1000;1980;60;5000;m²;Sumarhús',
    ]))

    expect(rules(a!).propertyType).toBe('einfamilienhaus')
  })

  it('sets no source areas for a share and says the figures cover the whole property', async () => {
    const [a] = await crawl([lot('1', 'Hrísrimi 8, 50% ehl.')], () => registerResponse([
      '1;2012-05-24 00:00:00.0;17350;65150;1994;88.5;3299;m²;Einbýli',
    ]))

    expect(a!.sourceLivingAreaSqm).toBeUndefined()
    expect(a!.sourceLandAreaSqm).toBeUndefined()
    expect(a!.description).toContain('gesamte Objekt')
    expect(a!.marketValue).toBeUndefined()
    expect(rules(a!)).toMatchObject({ livingAreaSqm: null, landAreaSqm: null })
  })

  it('drops size and year when the valuation collapsed since that contract', async () => {
    const [a] = await crawl([lot('1', 'Bjarkarholt 32')], () => registerResponse([
      '1;2020-12-31 00:00:00.0;54500;12900;1976;135.8;2819;m²;Fjölbýli',
    ]))

    expect(a!.sourceLivingAreaSqm).toBeUndefined()
    expect(a!.description).toContain('12.900.000 ISK')
    expect(a!.marketValue).toBeUndefined()
    expect(a!.description).not.toContain('Baujahr')
  })

  it('keeps the listings when the register cannot be loaded', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const auctions = await crawl([lot('1', 'Hús 1')], () => new Response('', { status: 429 }))

    expect(auctions).toHaveLength(1)
    expect(auctions[0]!.description).toBeNull()
  })
})
