import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const archiveDetailCapture = vi.fn()
const ensureAuctionIdentity = vi.fn()
vi.mock('~/server/utils/auction-identity', () => ({ ensureAuctionIdentity }))
vi.mock('~/server/utils/fetch-archive', () => ({ archiveDetailCapture }))

const LIST_WITH_ONE_ITEM = `
<ul class="AdResults"><li><a class="Ad" href="/annonce/1/2/3/12345.html">
  <span class="Location"><span class="City">Rennes</span></span>
  <span class="Description"><span class="Name">Maison</span></span>
</a></li></ul>
<input name="total" value="1"><input name="limit" value="5">`
const EMPTY_LIST = '<ul class="AdResults"></ul><input name="total" value="0"><input name="limit" value="5">'
const DETAIL = '<div class="AdContent"><span class="Number">12345</span></div>'

function stubLicitor(failingRegion: string | null): void {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (failingRegion && url.includes(failingRegion)) return new Response('gone', { status: 404 })
    if (url.includes('12345.html')) return new Response(DETAIL)
    if (url.includes('bretagne-grand-ouest')) return new Response(LIST_WITH_ONE_ITEM)
    return new Response(EMPTY_LIST)
  }))
}

beforeEach(() => {
  archiveDetailCapture.mockReset().mockResolvedValue(undefined)
  ensureAuctionIdentity.mockReset().mockResolvedValue(undefined)
})
afterEach(() => vi.unstubAllGlobals())

const RICH_DETAIL = `<div class="AdContent"><p class="Number">12345</p>
  <section class="AddressBlock"><div class="Lot">
    <div class="FirstSousLot SousLot"><h2>Une maison d'habitation</h2>
      <p>de 118,28 m², de cinq pièces, comprenant :<br />deux chambres<br />sur un terrain de 7.325 m²</p></div>
    <h3>Mise à prix : 50 000 €</h3></div>
    <div class="Pictures"><a rel="lightbox[001]" href="/data/pub/pic/a/1.jpg"></a></div>
    <div class="Location"><p class="City">Rennes</p>
      <p class="Map"><a href="https://maps.google.fr/maps?q=48.11,-1.67&amp;z=13">plan</a></p></div>
  </section>
  <a href="https://www.licitor.com/data/pub/media/annonce/11/1.pdf">PV descriptif</a>
  <a href="/data/pub/doc/2.pdf">Autre</a></div>`

describe('licitor crawl', () => {
  it('creates the auction identity before archiving its detail page (foreign key)', async () => {
    stubLicitor(null)
    const { licitorCrawler } = await import('./index')
    await licitorCrawler.crawl({ region: 'all' })
    expect(ensureAuctionIdentity).toHaveBeenCalledWith([expect.objectContaining({ externalId: '12345' })])
    expect(ensureAuctionIdentity.mock.invocationCallOrder[0]!).toBeLessThan(
      archiveDetailCapture.mock.invocationCallOrder[0]!,
    )
  })

  it('reads sizes, position, photos and documents from the ad', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('12345.html')) return new Response(RICH_DETAIL)
      return new Response(url.includes('bretagne-grand-ouest') ? LIST_WITH_ONE_ITEM : EMPTY_LIST)
    }))
    const { licitorCrawler } = await import('./index')
    const [auction] = (await licitorCrawler.crawl({ region: 'all' })).auctions
    expect(auction).toMatchObject({
      sourceLivingAreaSqm: 118.28,
      sourceLandAreaSqm: 7325,
      sourceRooms: 5,
      lat: 48.11,
      lng: -1.67,
      photoCount: 1,
    })
    expect(auction?.attachments).toEqual([
      expect.objectContaining({ kind: 'appraisal', label: 'PV descriptif', filename: '1.pdf' }),
    ])
  })


  it('reports success when every grande région was fetched', async () => {
    stubLicitor(null)
    const { licitorCrawler } = await import('./index')

    const result = await licitorCrawler.crawl({ region: 'all' })

    expect(result.auctions.map((a) => a.externalId)).toEqual(['12345'])
    expect(result.platformsSucceeded).toEqual(['fr-licitor'])
  })

  it('keeps the other regions\' listings but withholds success when one région fails', async () => {
    stubLicitor('paris-et-ile-de-france')
    const { licitorCrawler } = await import('./index')

    const result = await licitorCrawler.crawl({ region: 'all' })

    expect(result.auctions.map((a) => a.externalId)).toEqual(['12345'])
    expect(result.platformsSucceeded).toEqual([])
  })

  it('fails the crawl instead of hiding an archive persistence failure', async () => {
    stubLicitor(null)
    archiveDetailCapture.mockRejectedValue(new Error('ENOSPC'))
    const { licitorCrawler } = await import('./index')

    await expect(licitorCrawler.crawl({ region: 'all' })).rejects.toThrow('ENOSPC')
  })
})
