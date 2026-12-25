import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { parseDetailPage, enrichOne } from './detail'

/** Trimmed /izsole/<uuid> markup (verified live against two auctions). */
const DETAIL_FIXTURE = `
<div class="gallery-indicators">
  <img class="gallery-indicator-thumb" src="https://izsoles.ta.gov.lv/gallery-thumbnail/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/17c06668-4a03-4577-ab8f-42a8c7aef9e8/a.jpg">
</div>
<div class="item">
  <img class="photo" src="https://izsoles.ta.gov.lv/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/17c06668-4a03-4577-ab8f-42a8c7aef9e8/a.jpg">
  <img class="photo" src="https://izsoles.ta.gov.lv/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/2b0a22e6-0458-48e0-b67c-a3fef5c7883d/b.jpg">
  <img class="photo" src="https://izsoles.ta.gov.lv/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/17c06668-4a03-4577-ab8f-42a8c7aef9e8/a.jpg">
</div>
<div class="object-info">
  <h4 class="object-title">Augusta Dombrovska iela 9B - 1A, Rīga</h4>
  <p class="object-data">Kadastra numurs :
    <a target="_blank" href="https://www.zemesgramata.lv/...">0100 916 4396</a>
    <br/>Domājamās daļas no īpašuma: 1/1
  <p class="announcement-coordinates">
    <i class="auction-map" data-lat="57.028469" data-long="24.113494"></i>
  </p>
  <div class="document-file text-center">
    <a title="Izsoles noteikumi.docx" href="https://izsoles.ta.gov.lv/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/00180362-56cd-4f42-9739-fa5e95b3ab66/Izsoles%20noteikumi.docx">Izsoles noteikumi.docx</a>
  </div>
  <div class="info-row">
    <div class="info-parameter">Nodrošinājuma maksa:</div>
    <div class="info-value object-data">€ 1 500.00</div>
  </div>
  <div class="valuation-file text-center">
    <a href="https://izsoles.ta.gov.lv/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/69aff3d6-1933-45b5-ab39-5b454bc56f2a/riga, augusta dombrovska iela 9b-1a bez pielikumiem.pdf">Īpašuma novērtējums</a>
  </div>
</div>
<div class="justify auction-main-text"><p>Rīgas apgabaltiesas ...</p></div>`

function makeAuction(overrides: Partial<Auction> = {}): Auction {
  return {
    platform: 'lv-eizsoles',
    country: 'lv',
    region: '',
    externalId: '13304c32-5eb6-4cc5-9906-8ebbfa616ec2',
    caseNumber: '',
    authority: 'Dana Krūmiņa',
    title: null,
    address: 'Augusta Dombrovska iela 9B - 1A, Rīga',
    marketValueEur: 2500,
    marketValueText: '€ 2 500.00',
    auctionDateIso: '2026-07-17T13:00:00',
    auctionDateText: '17.07.2026, 13:00 Uhr',
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    detailUrl: 'https://izsoles.ta.gov.lv/izsole/13304c32-5eb6-4cc5-9906-8ebbfa616ec2',
    pdfUrlUpstream: null,
    detailUrlUpstream: 'https://izsoles.ta.gov.lv/izsole/13304c32-5eb6-4cc5-9906-8ebbfa616ec2',
    attachments: [],
    description: 'Sākumcena: € 1 875.00\n\nRīgas apgabaltiesas iecirkņa Nr.47 ...',
    photoCount: 1,
    thumbnailUrl: 'https://izsoles.ta.gov.lv/gallery-thumbnail/attachments/x/y/a.jpg',
    ...overrides,
  }
}

// archiveDetailCapture (called from enrichOne) goes through getPool(), which
// reads useRuntimeConfig().databaseUrl — undefined here, so it safely no-ops.
beforeEach(() => vi.stubGlobal('useRuntimeConfig', () => ({})))
afterEach(() => vi.unstubAllGlobals())

describe('parseDetailPage', () => {
  it('collects deduped full-size photos, skipping gallery thumbnails', () => {
    const d = parseDetailPage(DETAIL_FIXTURE)
    expect(d.photoUrls).toEqual([
      'https://izsoles.ta.gov.lv/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/17c06668-4a03-4577-ab8f-42a8c7aef9e8/a.jpg',
      'https://izsoles.ta.gov.lv/attachments/13304c32-5eb6-4cc5-9906-8ebbfa616ec2/2b0a22e6-0458-48e0-b67c-a3fef5c7883d/b.jpg',
    ])
  })

  it('collects the valuation and the other documents as fetchable urls', () => {
    const d = parseDetailPage(DETAIL_FIXTURE)
    expect(d.documents.map((doc) => [doc.kind, doc.filename])).toEqual([
      ['other', 'Izsoles noteikumi.docx'],
      ['appraisal', 'riga, augusta dombrovska iela 9b-1a bez pielikumiem.pdf'],
    ])
    expect(d.documents[1]!.proxyUrl).toContain('/riga,%20augusta%20dombrovska%20iela')
    expect(d.deposit).toBe(1500)
  })

  it('extracts cadastre number, ownership share and coordinates', () => {
    const d = parseDetailPage(DETAIL_FIXTURE)
    expect(d.kadastraNumurs).toBe('0100 916 4396')
    expect(d.domajamasDalas).toBe('1/1')
    expect(d.lat).toBe(57.028469)
    expect(d.lng).toBe(24.113494)
    expect(d.hasContent).toBe(true)
  })

  it('reports missing auction content', () => {
    const d = parseDetailPage('<html><body><div class="search-form"></div></body></html>')
    expect(d.hasContent).toBe(false)
  })
})

describe('enrichOne', () => {
  it('appends labelled object data to the existing notice text and fills gallery + gutachten', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(DETAIL_FIXTURE)))
    const a = makeAuction()
    await enrichOne(a)
    expect(a.description).toContain('Sākumcena: € 1 875.00')
    expect(a.description).toContain('Kadastra numurs: 0100 916 4396')
    expect(a.description).toContain('Domājamās daļas no īpašuma: 1/1')
    expect(a.photoUrls).toHaveLength(2)
    expect(a.photoCount).toBe(2)
    expect(a.attachments).toHaveLength(2)
    expect(a.attachments[1]).toMatchObject({ kind: 'appraisal', label: 'Īpašuma novērtējums' })
    expect(a.sourceSecurityDeposit).toBe(1500)
    expect(a.lat).toBe(57.028469)
    expect(a.lng).toBe(24.113494)
  })

  it('throws when the response is not a detail page (invalid session/redirect)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html><body>meklēšana</body></html>')))
    await expect(enrichOne(makeAuction())).rejects.toThrow('unexpected page')
  })

  it('throws on upstream errors so the enrich task retries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 502 })))
    await expect(enrichOne(makeAuction())).rejects.toThrow('502')
  })
})
