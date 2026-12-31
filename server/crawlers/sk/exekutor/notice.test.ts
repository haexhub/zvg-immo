import { describe, expect, it } from 'vitest'
import { parseAnnouncement, parseCorrection } from './notice'
import { announcementPage, cancellationPage, changePage, fixPage } from './test-fixtures'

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

  it('adds up the values of several property blocks', () => {
    const page = announcementPage({ extra: ['Všeobecná hodnota nehnuteľnosti určená', 'znaleckým posudkom:', '1500 EUR'] })
    expect(parseAnnouncement(page)!.marketValue).toBe(813500)
  })

  it.each([
    ['Popis stavby:', 'bytový dom, byt č. 2 na 2. poschodí'],
    ['Doplňujúce informácie:', '3 izbový byt v osobnom vlastníctve'],
  ])('recognises a flat named under "%s" without keeping the text', (label, text) => {
    const a = parseAnnouncement(announcementPage({ building: '9', extra: [label, text] }))!
    expect(a).toMatchObject({ title: 'Byt', landAreaSqm: null })
    expect(a.description).not.toContain(text)
  })

  it('pairs each size with its own parcel when a building comes first', () => {
    const page = announcementPage().replace('<td><nobr>Parcela</nobr>', '<td><nobr>Číslo&nbsp;parcely:</nobr></td><td><nobr>999</nobr></td><td><nobr>Parcela</nobr>')
    expect(parseAnnouncement(page)!.description).toContain('2365/7 (132 m²')
    expect(parseAnnouncement(page)!.description).toContain('1935/1 (788 m²')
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
      cancels: true, ref: 'X077117', caseNumber: '336EX 256/25', originalDate: '2027-02-15', newDate: null, newTime: null,
    })
  })

  it.each([
    ['termín konania dražby na dátum 22.03.2027 v čase o 08:30 hod. -všetky ostatné údaje zo dňa 1.1.2027 platia', '2027-03-22', '08:30:00'],
    ['termín konania dražby z 15.2.2027 na 22.3.2027 o 9:00', '2027-03-22', '09:00:00'],
    ['termín konania dražby 15. 2. 2027 sa mení na 22. 3. 2027', '2027-03-22', null],
    ['Dátum konania dražby: 22.3.2027', '2027-03-22', null],
  ])('reads the new date from "%s"', (change, newDate, newTime) => {
    expect(parseCorrection(changePage('X1', change))).toMatchObject({ cancels: false, newDate, newTime })
  })

  it('reads a date put right by a correction of errors', () => {
    expect(parseCorrection(fixPage('X1', 'Dátum konania dražby je 22. 3. 2027'))).toMatchObject({ newDate: '2027-03-22' })
  })

  it.each([
    'Výška zábezpeky je 48150 EUR.',
    'termín obhliadky nehnuteľnosti na 1.2.2027',
  ])('leaves the date alone for "%s"', (change) => {
    expect(parseCorrection(changePage('X1', change)).newDate).toBeNull()
  })
})
