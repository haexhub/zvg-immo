import { describe, expect, it } from 'vitest'
import { buildHrAuctions } from './list'

const HEADER = [
  'Nadležno tijelo', 'Poslovni broj spisa', 'Opis', 'Vrsta predmeta prodaje', 'Utvrđena vrijednost',
  'ID nadmetanja', 'Datum i vrijeme završetka nadmetanja', 'Početna cijena za nadmetanje', 'Iznos jamčevine',
].map((h) => `"${h}"`).join(';')

function row(id: string, kind: string, value = '163000.00'): string {
  return `"Općinski sud u Primjeru";"OVR-1/2026";"Kuća i dvor, k.č. 1";"${kind}";${value};${id};"2027-01-27 13:59:59";130400.00;16300.00`
}

const csv = [HEADER, row('46171', 'nekretnina'), row('46172', 'pokretnina'), row('46173', 'nekretnina')].join('\n')
const listed = [{ idNdmt: 46171, uuid: 'aaaa-1111' }, { idNdmt: 46172, uuid: 'bbbb-2222' }]

describe('buildHrAuctions', () => {
  it('maps a listed property with value, starting bid, deposit and detail link', () => {
    const [auction] = buildHrAuctions(csv, listed)
    expect(auction).toMatchObject({
      platform: 'hr-fina',
      country: 'hr',
      externalId: '46171',
      caseNumber: 'OVR-1/2026',
      authority: 'Općinski sud u Primjeru',
      title: 'Nekretnina',
      description: 'Kuća i dvor, k.č. 1',
      marketValue: 163000,
      marketValueEur: 163000,
      currency: 'EUR',
      startingBid: 130400,
      sourceSecurityDeposit: 16300,
      auctionDateIso: '2027-01-27T13:59:59',
      detailUrl: 'https://ponip.fina.hr/ocevidnik-web/predmet_prodaje/aaaa-1111',
    })
  })

  it('leaves out other goods and properties that are neither announced nor running', () => {
    expect(buildHrAuctions(csv, listed).map((a) => a.externalId)).toEqual(['46171'])
  })

  it('leaves the value empty when the register states none', () => {
    const [auction] = buildHrAuctions([HEADER, row('46171', 'nekretnina', '')].join('\n'), listed)
    expect(auction).toMatchObject({ marketValue: null, marketValueEur: null, currency: 'EUR' })
  })

  it('refuses a file without the expected columns', () => {
    expect(() => buildHrAuctions('"x";"y"\n1;2', listed)).toThrow(/CSV/)
  })
})
