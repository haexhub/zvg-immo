import { describe, expect, it } from 'vitest'
import type { Auction } from '~/types/auction'
import { applyHrDetail } from './detail'
import { hrDetailPage, hrLicitatorPage } from './test-fixtures'

function applied(html: string): Auction {
  const auction = { title: 'Nekretnina', address: null } as Auction
  applyHrDetail(auction, html)
  return auction
}

describe('applyHrDetail', () => {
  it('reads address, region and kind, preferring the building over its yard', () => {
    expect(applied(hrDetailPage())).toMatchObject({
      title: 'Kuća',
      address: 'Glavna 4, Gornje Selo, Rogoznica, Šibensko-kninska županija',
    })
  })

  it('adds up the parcel areas as land area', () => {
    expect(applied(hrDetailPage())).toMatchObject({ sourceLandAreaSqm: 1320.5, sourceLivingAreaSqm: null })
  })

  it('takes a flat area as living area, not as land', () => {
    const html = hrDetailPage({ objects: [{ kind: 'stan', area: '54,30 m2' }] })
    expect(applied(html)).toMatchObject({ title: 'Stan', sourceLivingAreaSqm: 54.3, sourceLandAreaSqm: null })
  })

  it('states no area when only a share is sold', () => {
    const html = hrDetailPage({ objects: [{ kind: 'kuća', area: '199,00 m2', share: 'Da' }] })
    expect(applied(html)).toMatchObject({ sourceLandAreaSqm: null, sourceLivingAreaSqm: null })
  })

  it('names the City of Zagreb once, without calling it a county', () => {
    const html = hrDetailPage({ objects: [{ kind: 'stan', area: '50,00 m2', street: 'Ilica 1', settlement: 'Zagreb', municipality: 'Grad  Zagreb', county: 'Grad Zagreb' }] })
    expect(applied(html).address).toBe('Ilica 1, Zagreb, Grad Zagreb')
  })

  it.each(['-', 'kčbr. 2333/1 k.o. Primjer', 'k.č. br. 12'])('leaves out "%s" as a street', (street) => {
    const html = hrDetailPage({ objects: [{ kind: 'oranica', area: '10,00 m2', street }] })
    expect(applied(html).address).toBe('Gornje Selo, Rogoznica, Šibensko-kninska županija')
  })

  it('takes the coordinates of the headline object', () => {
    const html = hrDetailPage({ objects: [
      { kind: 'dvor', area: '10,00 m2' },
      { kind: 'kuća', area: '99,00 m2', latitude: '46.167892734330930', longitude: '17.155862769096604' },
    ] })
    expect(applied(html)).toMatchObject({ lat: 46.16789273433093, lng: 17.155862769096604 })
  })

  it('falls back to the coordinates of another object of the sale', () => {
    const html = hrDetailPage({ objects: [
      { kind: 'kuća', area: '99,00 m2' },
      { kind: 'dvor', area: '10,00 m2', latitude: '45.8', longitude: '15.9' },
    ] })
    expect(applied(html)).toMatchObject({ lat: 45.8, lng: 15.9 })
  })

  it.each([['0', '0'], ['15.9', '45.8'], ['', '']])('ignores the point "%s/%s" outside Croatia', (latitude, longitude) => {
    const html = hrDetailPage({ objects: [{ kind: 'kuća', area: '99,00 m2', latitude, longitude }] })
    expect(applied(html).lat).toBeUndefined()
  })

  it.each([
    [['oranica', 'dvorište', 'stambena zgrada'], 'Stambena zgrada'],
    [['dvorište', 'gospodarska zgrada'], 'Gospodarska zgrada'],
    [['garaža', 'poslovna zgrada'], 'Poslovna zgrada'],
    [['oranica', 'zgrada mješovite uporabe'], 'Zgrada mješovite uporabe'],
  ])('names the building among %j', (kinds, title) => {
    const html = hrDetailPage({ objects: kinds.map((kind) => ({ kind, area: '10,00 m2' })) })
    expect(applied(html).title).toBe(title)
  })

  it('does not repeat the word for county', () => {
    const html = hrDetailPage({ objects: [{ kind: 'kuća', area: '9,00 m2', county: 'Istarska županija' }] })
    expect(applied(html).address).toBe('Glavna 4, Gornje Selo, Rogoznica, Istarska županija')
  })

  it.each(['podrum', 'spremište', 'skladište'])('does not count a %s as land', (kind) => {
    const html = hrDetailPage({ objects: [{ kind, area: '12,00 m2' }] })
    expect(applied(html).sourceLandAreaSqm).toBeNull()
  })

  it('links the pictures of the gallery, and none without one', () => {
    expect(applied(hrLicitatorPage()).photoUrls).toEqual(['https://ponip.fina.hr/ocevidnik-web/predmet_prodaje/slika/769'])
    expect(applied(hrDetailPage()).photoUrls).toBeUndefined()
  })

  it('refuses a page without the object table', () => {
    expect(() => applied('<html><body>Greška</body></html>')).toThrow(/not a lot page/)
  })
})
