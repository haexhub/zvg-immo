import { describe, expect, it } from 'vitest'
import { parseAnnouncement, parseCorrection } from './notice'
import { announcementPage, cancellationPage, changePage } from './test-fixtures'

describe('parseAnnouncement', () => {
  it('reads date, place, prices and land of a whole property', () => {
    expect(parseAnnouncement(announcementPage())).toEqual({
      caseNumber: '336EX 256/25',
      auctionDateIso: '2027-02-15T10:00:00',
      title: 'Rodinný dom',
      address: 'Vzorová Ves, okres Banská Bystrica',
      description: 'Kataster Vzorov, list vlastníctva 1499. Parcely: 2365/7 (132 m², Zastavaná plocha a nádvorie); 1935/1 (788 m², Záhrada). Podiel: 1/1',
      landAreaSqm: 920,
      startingBid: 81200.5,
      marketValue: 812000,
    })
  })

  it('never carries the owner', () => {
    expect(JSON.stringify(parseAnnouncement(announcementPage()))).not.toMatch(/Vzor\b|Tajná/)
  })

  it.each([
    ['a share', { share: '1/4' }],
    ['a flat', { extra: ['Byty:', 'Byt č. 1-A, poschodie 1'] }],
  ])('gives no land area for %s', (_, opts) => {
    expect(parseAnnouncement(announcementPage(opts))!.landAreaSqm).toBeNull()
  })

  it.each([
    [{ building: '10' }, 'Záhrada'],
    [{ building: null, extra: ['Byty:'] }, 'Byt'],
  ])('names the property when the building kind is missing (%o)', (opts, title) => {
    expect(parseAnnouncement(announcementPage(opts))!.title).toBe(title)
  })

  it('drops the code in front of a kind', () => {
    expect(parseAnnouncement(announcementPage({ building: '10 - rodinný dom' }))!.title).toBe('Rodinný dom')
  })

  it('takes no code number as a title', () => {
    const page = announcementPage({ building: null }).replace('Záhrada', '4')
    expect(parseAnnouncement(page)!.title).toBe('Zastavaná plocha a nádvorie')
  })

  it('takes only the fractions of a share, never words around them', () => {
    const a = parseAnnouncement(announcementPage({ share: '1/4 (Peter Vzor), 2/8' }))!
    expect(a.description).toContain('Podiel: 1/4, 2/8')
    expect(a.description).not.toContain('Vzor)')
  })

  it('skips movable property', () => {
    expect(parseAnnouncement(announcementPage({ realEstate: false, building: null }))).toBeNull()
  })

  it('rejects a page that is no notice', () => {
    expect(() => parseAnnouncement('<html><body>Request Rejected</body></html>')).toThrow(/not a notice/)
  })
})

describe('parseCorrection', () => {
  it('reads what a call-off ends', () => {
    expect(parseCorrection(cancellationPage('X077117'))).toEqual({
      cancels: true, ref: 'X077117', caseNumber: '336EX 256/25', originalDate: '2027-02-15', newDateIso: null,
    })
  })

  it('reads a moved date', () => {
    const page = changePage('X077796', 'termín konania dražby na dátum 22.03.2027 v čase o 08:30 hod.')
    expect(parseCorrection(page)).toMatchObject({ cancels: false, newDateIso: '2027-03-22T08:30:00' })
  })

  it('leaves the date alone when something else changes', () => {
    expect(parseCorrection(changePage('X1', 'Výška zábezpeky je 48150 EUR.')).newDateIso).toBeNull()
  })
})
