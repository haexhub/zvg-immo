import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { parseDetailPage, enrichOne } from './detail'
import { parseLtArea } from './text'

/** Trimmed-down auction.do markup (live ids 343408, 342470, 342917). */
const li = (label: string, value: string) =>
  `<li><span class="left">\n\t${label}:</span><span class="right">${value}</span></li>`

function asset(kind: string, rows: [string, string][], images: number[] = []): string {
  return `<div class="product_desc"><h2>\n Parduodamas turtas: ${kind}\n</h2>
    <div class="gallery">
      <a href="/evs/pages/map/photo.jpg?mapObjectId=1" class="url fancybox-map fancybox.image hidden">Žemėlapis</a>
      ${images.map((i) => `<a href="/evap-image/image/331902/${i}/hd" class="fancybox-gallery fancybox.image">1</a>`).join('')}
    </div><ul class="list">${rows.map(([l, v]) => li(l, v)).join('')}</ul></div>`
}

const HOUSE_FIXTURE = `
<ul class="list">${li('Garantinis įnašas', '17 733 Eur')}${li('Apie objektą', '<p>Parduodamas namas su sklypu.</p><p>Namo statybos metai – 1951 m.</p>')}</ul>
${asset(
  'Gyvenamas namas',
  [
    ['Parduodama turto dalis', '1/1'],
    ['Kambarių/patalpų skaičius', '4'],
    ['Bendras turto plotas', '145,77&#32;\n kv. m'],
    ['Parduodamo turto dalies plotas', '145,77&#32; kv. m'],
    ['Turto potipis', 'Pastatai'],
    ['Aprašymas', '<p>Gyvenamasis namas.</p>'],
    ['Adresas', 'Kauno r. sav. Tauralaukio k. Kaimynų g. 15'],
  ],
  [889118, 889119, 889118],
)}
${asset('Žemės sklypas', [
  ['Parduodama turto dalis', '1/1'],
  ['Bendras turto plotas', '6,69&#32; a.&#32; (0,07 &#32;ha.)'],
  ['Parduodamo turto dalies plotas', '6,69&#32; a.&#32; (0,07 &#32;ha.)'],
  ['Turto potipis', 'Sklypai'],
])}
<a class="margin-right-sm file-viewer-link" href="/evs/pages/auctionFiles/21914" title="NT Registras.pdf"> NT Registras.pdf</a>`

const SHARE_FIXTURE = `
${asset('Žemės sklypas', [
  ['Parduodama turto dalis', '1/3'],
  ['Bendras turto plotas', '6 a. (0,06 ha.)'],
  ['Parduodamo turto dalies plotas', '2 a. (0,02 ha.)'],
  ['Turto potipis', 'Sklypai'],
])}
${asset('Sodo pastatas', [
  ['Parduodama turto dalis', '1/3'],
  ['Bendras turto plotas', '72,97 kv. m'],
  ['Parduodamo turto dalies plotas', '24,32 kv. m'],
  ['Turto potipis', 'Pastatai'],
])}
${asset('Šiltnamis', [
  ['Parduodama turto dalis', '1/3'],
  ['Užstatytas plotas', '36 kv. m'],
  ['Turto potipis', 'Pastatai'],
])}`

function makeAuction(overrides: Partial<Auction> = {}): Auction {
  return {
    platform: 'lt-eaukcionai',
    country: 'lt',
    region: '',
    externalId: '333292',
    caseNumber: '329744',
    authority: '',
    title: 'Žemės sklypas',
    address: null,
    marketValueEur: 39168,
    marketValueText: '39.168 €',
    auctionDateIso: null,
    auctionDateText: null,
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl: 'https://www.eaukcionai.lt/evs/pages/auction.do?id=333292&number=329744',
    pdfUrlUpstream: null,
    detailUrlUpstream: 'https://www.eaukcionai.lt/evs/pages/auction.do?id=333292&number=329744',
    attachments: [],
    description: null,
    photoCount: 0,
    thumbnailUrl: null,
    ...overrides,
  }
}

// archiveDetailCapture (called from enrichOne) goes through getPool(), which
// reads useRuntimeConfig().databaseUrl — undefined here, so it safely no-ops.
beforeEach(() => vi.stubGlobal('useRuntimeConfig', () => ({})))
afterEach(() => vi.unstubAllGlobals())

describe('parseLtArea', () => {
  it('parses "kv. m" values', () => {
    expect(parseLtArea('10,68 kv. m')).toBe(10.68)
  })

  it('parses Ar ("a") values to m²', () => {
    expect(parseLtArea('13 a. (0,13 ha.)')).toBe(1300)
  })

  it('parses hectare values to m²', () => {
    expect(parseLtArea('2,5 ha')).toBe(25000)
  })

  it('parses space-grouped thousands', () => {
    expect(parseLtArea('1 234,56 kv. m')).toBe(1234.56)
  })

  it('returns null for text without a recognised unit', () => {
    expect(parseLtArea('nenurodyta')).toBeNull()
  })
})

describe('parseDetailPage', () => {
  it('reads every asset of the lot, the deposit, documents and gallery', () => {
    const d = parseDetailPage(HOUSE_FIXTURE)
    expect(d.assets.map((a) => a.kind)).toEqual(['Gyvenamas namas', 'Žemės sklypas'])
    expect(d.deposit).toBe(17733)
    expect(d.about).toBe('Parduodamas namas su sklypu.\nNamo statybos metai – 1951 m.')
    expect(d.documents).toEqual([
      { fileId: '21914', filename: 'NT Registras.pdf', url: 'https://www.eaukcionai.lt/evs/pages/auctionFiles/21914' },
    ])
    expect(d.photoUrls).toEqual([
      'https://www.eaukcionai.lt/evap-image/image/331902/889118/hd',
      'https://www.eaukcionai.lt/evap-image/image/331902/889119/hd',
    ])
  })
})

describe('enrichOne', () => {
  it('takes living area, rooms and land from the matching assets', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(HOUSE_FIXTURE)))
    const a = makeAuction()
    await enrichOne(a)
    expect(a.sourceLivingAreaSqm).toBe(145.77)
    expect(a.sourceRooms).toBe(4)
    expect(a.sourceLandAreaSqm).toBe(669)
    expect(a.sourceSecurityDeposit).toBe(17733)
    expect(a.address).toBe('Kauno r. sav. Tauralaukio k. Kaimynų g. 15')
    expect(a.description).toContain('Namo statybos metai – 1951 m.')
    expect(a.description).toContain('Gyvenamasis namas.')
    expect(a.attachments).toHaveLength(1)
    expect(a.photoCount).toBe(2)
  })

  it('uses the share area for a plot share and leaves floor area empty', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(SHARE_FIXTURE)))
    const a = makeAuction()
    await enrichOne(a)
    expect(a.sourceLandAreaSqm).toBe(200)
    expect(a.sourceLivingAreaSqm).toBeNull()
    expect(a.photoUrls).toBeUndefined()
  })

  it('throws on upstream errors so the enrich task retries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })))
    await expect(enrichOne(makeAuction())).rejects.toThrow('503')
  })
})
