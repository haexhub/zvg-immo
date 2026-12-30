import { describe, expect, it } from 'vitest'
import type { Auction } from '~/types/auction'
import { applyHrDetail } from './detail'
import { hrDetailPage } from './test-fixtures'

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

  it('refuses a page without the object table', () => {
    expect(() => applied('<html><body>Greška</body></html>')).toThrow(/not a lot page/)
  })
})
