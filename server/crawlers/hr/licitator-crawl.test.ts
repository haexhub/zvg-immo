import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchHr } from './fetch'
import { fetchAllListings } from './list'
import { hrLicitatorPage } from './test-fixtures'

vi.mock('./fetch', () => ({ fetchHr: vi.fn() }))

const lot = (idNdmt: number, uuid: string, nazivNacProdaje = 'Prodaja') =>
  ({ idNdmt, uuid, vrPostupka: 4, nazivNacProdaje, poslBrSpisa: 'K', nazIzd: 'P', pocCijenaNdmt: 1, zavNdmtFmt: '23.02.2027. 11:59:59' })
const CSV = [
  'Nadležno tijelo', 'Poslovni broj spisa', 'Opis', 'Vrsta predmeta prodaje', 'Utvrđena vrijednost',
  'ID nadmetanja', 'Datum i vrijeme završetka nadmetanja', 'Početna cijena za nadmetanje', 'Iznos jamčevine',
].join(';') + '\nS;1;x;nekretnina;1;1;2027-01-01 10:00:00;1;1'

function register(announced: object[], running: object[], page: (path: string) => string) {
  vi.mocked(fetchHr).mockImplementation(async (path) => {
    if (path === '/pregled/najava') return JSON.stringify(announced)
    if (path === '/pregled/tijek') return JSON.stringify(running)
    return path === '/preuzmi/csv' ? CSV : page(path)
  })
}

describe('fetchAllListings', () => {
  beforeEach(() => { vi.mocked(fetchHr).mockReset() })

  it('takes a sale listed twice once and leaves out a lease', async () => {
    register([lot(2, 'a'), lot(3, 'b', 'Zakup')], [lot(2, 'a')], () => hrLicitatorPage())
    const result = await fetchAllListings()
    expect(result.auctions.map((a) => a.externalId)).toEqual(['2'])
    expect(result.complete).toBe(true)
  })

  it('keeps the other sales and reports incomplete when a page fails', async () => {
    register([lot(2, 'a'), lot(3, 'b')], [], (path) => {
      if (path.endsWith('/a')) throw new Error('HTTP 404')
      return hrLicitatorPage()
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await fetchAllListings()
    expect(result.auctions.map((a) => a.externalId)).toEqual(['3'])
    expect(result.complete).toBe(false)
  })
})
