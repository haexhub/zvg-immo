import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { enrichOne, type SiDetail } from './detail'

const file = (name: string, mimeType: string, type?: string, permissionRequired = 'none') => ({
  fileId: `id-${name}`,
  attachmentTypeRelation: type ? { valueContent: type } : null,
  fileIdRelation: { safeName: name, mimeType, size: 1000, urlQuery: `?id=${name}&t=x`, permissionRequired },
})

const subject = (kind: string, type: string, area: string, share = '1/1') => ({
  propertyKindRelation: { valueCode: kind, valueContent: '' },
  subjectTypeRelation: { valueContent: type },
  area,
  shareInTheBasicLegalPosition: share,
})

// Trimmed publication/single response: a house plot, a second parcel, a shared
// access road, a flat and a garage.
const DETAIL: SiDetail = {
  values: {
    root: { saleDescription: '\nPredmet prodaje je hiša.\n\n\n\nIzklicna cena znaša 24.500 EUR.\n' },
    subjects: [
      subject('01', 'Hiše', '835'),
      subject('01', 'Zemljišča', '581'),
      subject('01', 'Zemljišča', '900', '1/36'),
      { ...subject('03', 'Stanovanja', '50.5'), roomsRelation: { valueContent: '2-sobno' } },
      subject('03', 'Garaže', '14'),
    ],
    subjectFiles: [[file('slika-1.png', 'image/png'), file('zaprto.png', 'image/png', undefined, 'bidder')], [file('slika-1.png', 'image/png')]],
    files: [file('cenitev.pdf', 'application/pdf', 'Cenitveno poročilo'), file('odredba.pdf', 'application/pdf', 'Odredba o prodaji')],
  },
}

const auction = () =>
  ({
    externalId: 'abc',
    platform: 'si-sodnedrazbe',
    country: 'si',
    description: 'Etage: 1. nadstropje · Kaution: 2.400 €',
    attachments: [],
    photoCount: 0,
    thumbnailUrl: null,
  }) as unknown as Auction

beforeEach(() => vi.stubGlobal('useRuntimeConfig', () => ({})))
afterEach(() => vi.unstubAllGlobals())

describe('enrichOne', () => {
  it('sums wholly owned subjects and collects every public file once', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(DETAIL))))
    const a = auction()
    await enrichOne(a)
    expect(a.sourceLandAreaSqm).toBe(1416)
    expect(a.sourceLivingAreaSqm).toBe(50.5)
    expect(a.sourceRooms).toBe(2)
    expect(a.description).toBe(
      'Predmet prodaje je hiša.\n\nIzklicna cena znaša 24.500 EUR.\n\nEtage: 1. nadstropje · Kaution: 2.400 €',
    )
    expect(a.photoUrls).toEqual(['https://api.sodnedrazbe.si/public/download?id=slika-1.png&t=x'])
    expect(a.attachments.map((x) => x.kind)).toEqual(['appraisal', 'announcement'])
  })

  it('throws on an unexpected response so the enrich task retries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')))
    await expect(enrichOne(auction())).rejects.toThrow('unexpected')
  })
})
