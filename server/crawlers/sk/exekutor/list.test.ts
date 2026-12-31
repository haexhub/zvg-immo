import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAllListings, type ExekutorCache } from './list'
import { announcementPage, cancellationPage, changePage, issueIndexPage, issuePage } from './test-fixtures'

const NOW = new Date('2026-12-31T09:00:00Z')
const cache = (): ExekutorCache => ({ issues: new Map(), notices: new Map() })
const correction = (id: string, x: string) => ({ id, x, title: 'Dražobná vyhláška – oprava/zmena/zrušenie-upustenie JUDr. A' })

function stubGazette(issues: Record<number, string>, notices: Record<string, string>) {
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('Zoznam.aspx')) return new Response(issueIndexPage(4000))
    const issue = /IdOVod=(\d+)/.exec(url)?.[1]
    if (issue) return new Response(issues[Number(issue)] ?? issuePage([]))
    const page = notices[/IdFormular=(\d+)/.exec(url)![1]!]
    return new Response(page ?? 'missing', { status: page ? 200 : 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('fetchAllListings', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists upcoming property auctions from recent issues', async () => {
    stubGazette(
      { 4000: issuePage([{ id: '1', x: 'X01' }, { id: '2', x: 'X02' }, { id: '3', x: 'X03' }, { id: '9', x: 'X09', title: 'Oznámenie o dobrovoľnej dražbe' }]) },
      { 1: announcementPage(), 2: announcementPage({ date: '30. 12. 2026' }), 3: announcementPage({ realEstate: false, building: null }) },
    )
    const auctions = await fetchAllListings(NOW, cache(), 3)
    expect(auctions).toHaveLength(1)
    expect(auctions[0]).toMatchObject({
      platform: 'sk-exekutor', country: 'sk', externalId: 'X01', caseNumber: '336EX 256/25',
      auctionDateIso: '2027-02-15T10:00:00', marketValue: 812000, currency: 'EUR', startingBid: 81200.5,
      sourceLandAreaSqm: 920, attachments: [],
      detailUrl: 'https://obchodnyvestnik.justice.gov.sk/ObchodnyVestnik/Formular/FormularDetailHtml.aspx?IdFormular=1',
    })
  })

  it('drops called-off auctions, matched by number or by case and date', async () => {
    stubGazette(
      {
        3999: issuePage([{ id: '1', x: 'X01' }, { id: '2', x: 'X02' }]),
        4000: issuePage([correction('8', 'X08'), correction('9', 'X09')]),
      },
      {
        1: announcementPage({ caseNumber: '1EX 1/25' }),
        2: announcementPage({ caseNumber: '2EX 2/25' }),
        8: cancellationPage('X01', 'unrelated'),
        9: cancellationPage('4774318', '2EX2/25'),
      },
    )
    expect(await fetchAllListings(NOW, cache(), 2)).toEqual([])
  })

  it('moves an auction to its new date', async () => {
    stubGazette(
      { 4000: issuePage([{ id: '1', x: 'X01' }, correction('8', 'X08')]) },
      { 1: announcementPage(), 8: changePage('X01', 'termín konania dražby na dátum 22.03.2027 v čase o 08:00 hod.') },
    )
    expect((await fetchAllListings(NOW, cache(), 1))[0]!.auctionDateIso).toBe('2027-03-22T08:00:00')
  })

  it('matches a reference to the notice id and leaves the sibling lot alone', async () => {
    stubGazette(
      { 4000: issuePage([{ id: '1', x: 'X01' }, { id: '2', x: 'X02' }, correction('8', 'X08')]) },
      { 1: announcementPage(), 2: announcementPage(), 8: cancellationPage('2') },
    )
    expect((await fetchAllListings(NOW, cache(), 1)).map((a) => a.externalId)).toEqual(['X01'])
  })

  it('keeps the time when only the day moves', async () => {
    stubGazette(
      { 4000: issuePage([{ id: '1', x: 'X01' }, correction('8', 'X08')]) },
      { 1: announcementPage(), 8: changePage('X01', 'termín konania dražby na dátum 22.03.2027') },
    )
    expect((await fetchAllListings(NOW, cache(), 1))[0]!.auctionDateIso).toBe('2027-03-22T10:00:00')
  })

  it('loads each issue and notice once', async () => {
    const fetch = stubGazette({ 4000: issuePage([{ id: '1', x: 'X01' }]) }, { 1: announcementPage() })
    const known = cache()
    await fetchAllListings(NOW, known, 2)
    await fetchAllListings(NOW, known, 2)
    // the index is read again, the rest is not
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  it('does not take a refusal page for an empty issue', async () => {
    stubGazette({ 4000: '<html><body>Request Rejected</body></html>' }, {})
    const known = cache()
    await expect(fetchAllListings(NOW, known, 1)).rejects.toThrow(/not an issue page/)
    expect(known.issues.size).toBe(0)
  })

  it('skips a broken notice and asks for it again next time', async () => {
    const fetch = stubGazette({ 4000: issuePage([{ id: '1', x: 'X01' }, { id: '7', x: 'X07' }]) }, { 1: announcementPage() })
    const known = cache()
    expect(await fetchAllListings(NOW, known, 1)).toHaveLength(1)
    await fetchAllListings(NOW, known, 1)
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('IdFormular=7'))).toHaveLength(2)
  })

  it('fails when many notices are broken', async () => {
    stubGazette({ 4000: issuePage([1, 2, 3, 4, 5, 6].map((n) => ({ id: `${n}`, x: `X0${n}` }))) }, {})
    await expect(fetchAllListings(NOW, cache(), 1)).rejects.toThrow(/404/)
  })
})
