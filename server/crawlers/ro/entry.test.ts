import { describe, expect, it } from 'vitest'
import { toAuction } from './entry'
import { repesEntry } from './test-fixtures'

describe('toAuction', () => {
  it('maps a flat, with the start in Romanian local time', () => {
    expect(toAuction(repesEntry())).toMatchObject({
      platform: 'ro-repes',
      country: 'ro',
      externalId: 'ASG01_1-a1',
      title: 'Apartament cu 2 camere',
      address: 'Strada Exemplu 3, Timisoara, județul Timis',
      auctionDateIso: '2027-03-16T09:00:00',
      startingBid: 250000,
      currency: 'RON',
      marketValue: null,
      sourceRooms: 2,
      sourceLivingAreaSqm: 48.5,
      sourceLandAreaSqm: null,
      lat: 45.75,
      lng: 21.22,
      description: 'Număr încăperi: 2. Suprafața utilă: 48.5 m².',
      detailUrl: 'https://prod.executori.ro/repes/listing/ASG01_1/a1',
      attachments: [{
        kind: 'announcement', filename: 'publicatie-ASG01_1-a1.pdf',
        proxyUrl: 'https://prod.executori.ro/repes/api/auctions/ASG01_1/a1/publication/',
      }],
    })
  })

  it('reads the surface of land', () => {
    const a = toAuction(repesEntry({ category: 'LND', properties: [['LTY', 'URBAN'], ['SUR', '3000']] }))
    expect(a).toMatchObject({ sourceLandAreaSqm: 3000, sourceLivingAreaSqm: null, description: 'Tip teren: URBAN. Suprafața: 3000 m².' })
  })

  it.each([
    ['1.046', 1046],
    ['3000', 3000],
    ['1.8', null],
    ['25', null],
    ['-3', null],
  ])('reads a land surface of "%s" as %s', (raw, sqm) => {
    const a = toAuction(repesEntry({ category: 'LND', properties: [['SUR', raw]] }))
    expect(a.sourceLandAreaSqm).toBe(sqm)
    expect(a.description).toBe(sqm == null ? null : `Suprafața: ${sqm} m².`)
  })

  it.each(['cotă de 1/2 teren', '1/2 teren arabil', 'vand 1/6 teren', 'cota parte din teren'])('gives no area for "%s"', (name) => {
    expect(toAuction(repesEntry({ category: 'LND', name, properties: [['SUR', '800']] })).sourceLandAreaSqm).toBeNull()
  })

  it('keeps the area of a flat sold with its share of the land', () => {
    const a = toAuction(repesEntry({ name: 'apartament si cotă indiviză de teren' }))
    expect(a.sourceLivingAreaSqm).toBe(48.5)
  })

  it('gives no area for a share', () => {
    const a = toAuction(repesEntry({ category: 'LND', name: 'cota de 1/12 din teren', properties: [['SUR', '28800']] }))
    expect(a.sourceLandAreaSqm).toBeNull()
  })

  it.each([
    'teren proprietatea debitorului Ion Exemplu',
    'apartament, CNP 1460101120889',
    'casă, proprietari Exemplu Ion',
  ])('replaces a title that names people: "%s"', (name) => {
    expect(toAuction(repesEntry({ name })).title).toBe('Apartament')
  })

  it.each([null, '0,0', 'x'])('leaves out unusable coordinates (%s)', (gps) => {
    expect(toAuction(repesEntry({ gps }))).toMatchObject({ lat: null, lng: null })
  })
})
