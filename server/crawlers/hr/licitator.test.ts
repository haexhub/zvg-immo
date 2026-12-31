import { describe, expect, it } from 'vitest'
import { buildLicitatorAuction } from './licitator'
import { hrDetailPage, hrLicitatorPage } from './test-fixtures'

const listed = {
  idNdmt: 62989,
  uuid: 'cccc-3333',
  vrPostupka: 4,
  poslBrSpisa: 'Klasa:1/2026',
  nazIzd: 'Primjer d.o.o.',
  pocCijenaNdmt: 30000,
  zavNdmtFmt: '23.02.2027. 11:59:59',
}

describe('buildLicitatorAuction', () => {
  it('reads a property from its listing and page', () => {
    expect(buildLicitatorAuction(listed, hrLicitatorPage())).toMatchObject({
      platform: 'hr-fina',
      externalId: '62989',
      caseNumber: 'Klasa:1/2026',
      authority: 'Primjer d.o.o.',
      description: 'Dvosobni stan',
      marketValue: 55000,
      startingBid: 30000,
      sourceSecurityDeposit: 3000,
      auctionDateIso: '2027-02-23T11:59:59',
      detailUrlUpstream: 'https://ponip.fina.hr/ocevidnik-web/predmet_prodaje/cccc-3333',
    })
  })

  it('leaves out a sale of goods', () => {
    const html = '<table id="pokretnineDetaljiTablica"></table>'
    expect(buildLicitatorAuction(listed, html)).toBeNull()
  })

  it('refuses a page that is not a lot page', () => {
    expect(() => buildLicitatorAuction(listed, '<p>Greška</p>')).toThrow(/not a lot page/)
  })

  it('leaves an empty value empty', () => {
    const html = hrLicitatorPage().replace('55.000,00 EUR', '')
    expect(buildLicitatorAuction(listed, html)).toMatchObject({ marketValue: null })
  })

  it('refuses a property page without the labelled fields', () => {
    expect(() => buildLicitatorAuction(listed, hrDetailPage())).toThrow(/no field/)
  })
})
