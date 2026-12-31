import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseAtNotice } from './result'

/** Cut-down Ediktsdatei notice. */
const notice = (heading: string, body = '', { court = 'BG Test', az = '001 4 E 9/26h', ez = '230', published = '10.12.2026', older = '' } = {}) => `
  <h1><small>Gerichtliche Versteigerungen</small></h1>
  <div id="title2">${court}, ${az}</div>
  <h1><small>${heading}</small></h1>
  <span class="col-sm-3">Bekannt gemacht am:</span><p class="col-sm-9">${published}</p>
  <p>01215 Testdorf EZ ${ez} BLNr. 32</p>
  <p>${body}</p>
  <!-- EdiBody: Änderungsprotokoll --><p>${older}</p>`

const meistbot = (amount: string) => `wird dem Meistbietenden um das Meistbot von <strong>${amount}</strong>&nbsp;EUR zugeschlagen.`
const without = notice('Zuschlag ohne Überbot - Top 1', meistbot('330.000,50'))
const final = (outcome: string, price: number | null) => ({ state: 'final', outcome, price, currency: 'EUR', rental: false })
const NOW = new Date('2026-12-31T00:00:00Z')

describe('parseAtNotice', () => {
  it('reads the hammer price, to the cent', () => {
    expect(parseAtNotice(without, NOW).result).toEqual(final('awarded', 330_000.5))
    expect(parseAtNotice(notice('Zuschlag nach Überbot - Top 1', meistbot('51.252,00')), NOW).result).toEqual(final('awarded', 51_252))
  })

  it('gives the amount as provisional while a higher offer can still be made', () => {
    const open = notice('Zuschlag mit Überbot - Top 1', meistbot('170.000,00'), { published: '10.12.2026' })
    expect(parseAtNotice(open, NOW).result).toEqual({ ...final('awarded', 170_000), recheckAt: new Date('2027-01-01T00:00:00Z') })
    expect(parseAtNotice(open, new Date('2027-01-01T00:00:00Z')).result).toEqual(final('awarded', 170_000))
  })

  const offers = (body: string) => notice('Schriftliche Anbote - Haus', `wurde beim Versteigerungstermin kein Bietanbot abgegeben. ${body}`)
  const round = offers('Eine Frist, die am 15.1.2027 endet. Die Kuverts werden in einer Tagsatzung am 3.03.2027 09:30 geöffnet.')

  it('says at once that nobody bid at the hearing, provisionally while written offers can come', () => {
    expect(parseAtNotice(round, NOW).result).toEqual({ ...final('no_bid_hearing', null), recheckAt: new Date('2027-03-17T00:00:00Z') })
  })

  it('keeps it to the hearing once the round is over: it may have ended with or without an offer', () => {
    expect(parseAtNotice(round, new Date('2027-03-17T00:00:00Z')).result).toEqual(final('no_bid_hearing', null))
    expect(() => parseAtNotice(offers(''), NOW)).toThrow('no date')
    expect(() => parseAtNotice(notice('Schriftliche Anbote - Haus', 'Frist, die am 1.10.2026 endet.'), NOW)).toThrow('no bid')
  })

  it('reports a dropped date as cancelled and an announced one as open', () => {
    expect(parseAtNotice(notice('Entfall des Termins - Top 1'), NOW).result).toEqual(final('cancelled', null))
    expect(parseAtNotice(notice('Versteigerung - Top 1'), NOW).result).toEqual({ state: 'pending' })
    expect(parseAtNotice(notice('Verschiebung - Top 1'), NOW).result).toEqual({ state: 'pending' })
  })

  it('ignores the superseded versions below the notice', () => {
    const changed = notice('Zuschlag ohne Überbot - Top 1', 'neu', { older: meistbot('1,00') })
    expect(() => parseAtNotice(changed, NOW)).toThrow('no amount')
  })

  it('throws on another page or a notice without its statement', () => {
    expect(() => parseAtNotice('<h1><small>Ediktsdatei</small></h1>', NOW)).toThrow('not a notice')
    expect(() => parseAtNotice(notice('Zuschlag ohne Überbot - Top 1'), NOW)).toThrow('no amount')
    expect(() => parseAtNotice(notice('Zuschlag mit Überbot - Top 1', meistbot('1,00'), { published: '' }), NOW)).toThrow('no publication date')
  })
})

describe('fetchResult', () => {
  const ref = {
    externalId: 'orig', detailUrl: 'https://edikte.justiz.gv.at/edikte/ex/exedi3.nsf/alldoc/orig!OpenDocument',
    day: '2026-12-09', region: 'Wien', authority: 'BG Test', caseNumber: '001 4 E 9/26h',
    title: 'Top 1', address: 'Teststraße 1, 1130 Wien', description: 'Grundbuch: 01215 Testdorf, EZ 230',
  }
  const pastRound = 'wurde beim Versteigerungstermin kein Bietanbot abgegeben. Frist, die am 01.10.2026 endet.'
  const row = (id: string, status: string, title = 'Top 1', plz = '1130') => `<tr><td></td>
    <td data-sort=""><a href="alldoc/${id}!OpenDocument">${status}</a></td><td>${plz} Wien Teststraße 1<br>Wohnung</td><td>${title}</td></tr>`
  const list = (...rows: string[]) => `<p id="treffer">${rows.length}</p><table class="table"><tbody>${rows.join('')}</tbody></table>`

  /** Serves the stored page, the search and notices by id; the rest is gone. */
  function portal(pages: Record<string, string>) {
    const fetch = vi.fn(async (url: string) => {
      const key = url.includes('submitSuche') ? 'search' : url.match(/alldoc\/([^!]+)/)![1]!
      return key in pages ? new Response(pages[key]) : new Response('', { status: 404 })
    })
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  afterEach(() => vi.unstubAllGlobals())

  it('reads the stored page when it turned into the outcome', async () => {
    const fetch = portal({ orig: notice('Entfall des Termins - Top 1') })
    await expect(fetchResult(ref)).resolves.toEqual(final('cancelled', null))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('finds the notice of this lot among those of the hearing day', async () => {
    const fetch = portal({
      search: list(
        row('aaa1', 'Zuschlag ohne Überbot'), row('aaa2', 'Zuschlag ohne Überbot', 'Top 2'),
        row('aaa3', 'Zuschlag ohne Überbot', 'Top 1', '1010'), row('aaa4', 'Zuschlag ohne Überbot'),
      ),
      aaa1: without,
      aaa4: notice('Zuschlag ohne Überbot - Top 1', meistbot('5,00'), { az: '001 4 E 8/26h' }),
    })
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 330_000.5))
    const search = fetch.mock.calls.map(([url]) => url).find((url) => url.includes('submitSuche'))!
    expect(search).toContain('BL=0&VVDat1=09.12.2026&VVDat2=09.12.2026')
  })

  it('takes the award that followed written offers', async () => {
    portal({
      orig: notice('Schriftliche Anbote - Top 1', pastRound),
      search: list(row('aaa1', 'Zuschlag ohne Überbot')),
      aaa1: without,
    })
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 330_000.5))
  })

  it('settles on "no bid at the hearing" when no award followed the round', async () => {
    portal({ orig: notice('Schriftliche Anbote - Top 1', pastRound), search: list() })
    await expect(fetchResult(ref)).resolves.toEqual(final('no_bid_hearing', null))
  })

  it('keeps "no bid at the hearing" against a dropped date of a lot with the same facts', async () => {
    portal({
      orig: notice('Schriftliche Anbote - Top 1', pastRound),
      search: list(row('aaa1', 'Entfall des Termins')),
      aaa1: notice('Entfall des Termins - Top 1'),
    })
    await expect(fetchResult(ref)).resolves.toEqual(final('no_bid_hearing', null))
  })

  it('does not search for an award while the round is open', async () => {
    const fetch = portal({ orig: notice('Schriftliche Anbote - Top 1', 'wurde beim Versteigerungstermin kein Bietanbot abgegeben. Frist, die am 1.10.2099 endet.') })
    await expect(fetchResult(ref)).resolves.toMatchObject({ outcome: 'no_bid_hearing', recheckAt: expect.any(Date) })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  const outbid = notice('Zuschlag mit Überbot - Top 1', meistbot('10,00'), { published: '01.10.2026' })

  it('looks for the award after a higher offer before settling the outbid one', async () => {
    portal({
      orig: outbid,
      search: list(row('aaa2', 'Zuschlag nach Überbot')),
      aaa2: notice('Zuschlag nach Überbot - Top 1', meistbot('20,00')),
    })
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 20))
  })

  it('settles the outbid amount when no later award is published', async () => {
    portal({ orig: outbid, search: list(row('aaa1', 'Zuschlag ohne Überbot')), aaa1: without })
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 10))
  })

  it.each([
    ['another lot with the same facts is open to a higher offer', {
      search: list(row('aaa1', 'Zuschlag mit Überbot'), row('aaa2', 'Zuschlag nach Überbot')),
      aaa1: notice('Zuschlag mit Überbot - Top 1', meistbot('10,00')),
      aaa2: notice('Zuschlag nach Überbot - Top 1', meistbot('20,00')),
    }],
    ['two later awards fit', {
      search: list(row('aaa1', 'Zuschlag nach Überbot'), row('aaa2', 'Zuschlag nach Überbot')),
      aaa1: notice('Zuschlag nach Überbot - Top 1', meistbot('20,00')),
      aaa2: notice('Zuschlag nach Überbot - Top 1', meistbot('30,00')),
    }],
  ])('keeps the outbid amount provisional when %s', async (_, pages) => {
    portal({ orig: outbid, ...pages })
    await expect(fetchResult(ref)).resolves.toEqual({ ...final('awarded', 10), recheckAt: expect.any(Date) })
  })

  it('keeps the outbid amount provisional when the notices cannot be searched', async () => {
    portal({ orig: outbid })
    await expect(fetchResult({ ...ref, caseNumber: '' })).resolves.toEqual({ ...final('awarded', 10), recheckAt: expect.any(Date) })
  })

  it('takes no later amount that is less than a quarter higher: it is another lot', async () => {
    portal({ orig: outbid, search: list(row('aaa2', 'Zuschlag nach Überbot')), aaa2: notice('Zuschlag nach Überbot - Top 1', meistbot('12,00')) })
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 10))
  })

  it('takes the exact quarter, to the cent', async () => {
    portal({
      orig: notice('Zuschlag mit Überbot - Top 1', meistbot('100.000,16'), { published: '01.10.2026' }),
      search: list(row('aaa2', 'Zuschlag nach Überbot')),
      aaa2: notice('Zuschlag nach Überbot - Top 1', meistbot('125.000,20')),
    })
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 125_000.2))
  })

  it('takes no notice that names another lot', async () => {
    portal({
      orig: notice('Versteigerung - Top 1'),
      search: list(row('aaa1', 'Zuschlag ohne Überbot')),
      aaa1: notice('Zuschlag ohne Überbot - Top 2', meistbot('1,00')),
    })
    await expect(fetchResult(ref)).resolves.toEqual({ state: 'pending' })
  })

  it('does not match a house number by its first digits', async () => {
    portal({ search: list(row('aaa1', 'Zuschlag ohne Überbot').replace('Teststraße 1<br>', 'Teststraße 10<br>')), aaa1: without })
    await expect(fetchResult(ref)).resolves.toEqual({ state: 'pending' })
  })

  it('does not choose between a later award and one that allowed no higher offer', async () => {
    portal({
      search: list(row('aaa1', 'Zuschlag ohne Überbot'), row('aaa2', 'Zuschlag nach Überbot')),
      aaa1: without,
      aaa2: notice('Zuschlag nach Überbot - Top 1', meistbot('500.000,00')),
    })
    await expect(fetchResult(ref)).resolves.toEqual({ state: 'pending' })
  })

  it('stays undecided when a listed notice is gone', async () => {
    portal({ orig: outbid, search: list(row('aaa1', 'Zuschlag nach Überbot')) })
    await expect(fetchResult(ref)).resolves.toEqual({ ...final('awarded', 10), recheckAt: expect.any(Date) })
    portal({ orig: notice('Schriftliche Anbote - Top 1', pastRound), search: list(row('aaa1', 'Zuschlag ohne Überbot')) })
    await expect(fetchResult(ref)).resolves.toEqual({ ...final('no_bid_hearing', null), recheckAt: expect.any(Date) })
  })

  it('throws when the list holds fewer rows than it reports', async () => {
    portal({ orig: outbid, search: list().replace('>0<', '>2<') })
    await expect(fetchResult(ref)).rejects.toThrow('not a complete result list')
  })

  it('prefers the award after a higher offer', async () => {
    portal({
      search: list(row('aaa1', 'Zuschlag mit Überbot'), row('aaa2', 'Zuschlag nach Überbot')),
      aaa1: notice('Zuschlag mit Überbot - Top 1', meistbot('10,00')),
      aaa2: notice('Zuschlag nach Überbot - Top 1', meistbot('20,00')),
    })
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 20))
  })

  it.each([
    ['two notices fit', { search: list(row('aaa1', 'Zuschlag ohne Überbot'), row('aaa2', 'Zuschlag ohne Überbot')), aaa1: without, aaa2: without }],
    ['the notice belongs to another court', { search: list(row('aaa1', 'Zuschlag ohne Überbot')), aaa1: notice('Zuschlag ohne Überbot - Top 1', meistbot('1,00'), { court: 'BG Other' }) }],
    ['the notice belongs to another land register entry', { search: list(row('aaa1', 'Zuschlag ohne Überbot')), aaa1: notice('Zuschlag ohne Überbot - Top 1', meistbot('1,00'), { ez: '231' }) }],
    ['the notice is for another street', { search: list(row('aaa1', 'Zuschlag ohne Überbot').replace('Teststraße 1<br>', 'Nebenweg 7<br>')), aaa1: without }],
    ['nothing is published', { search: list() }],
  ])('waits when %s', async (_, pages) => {
    portal(pages as Record<string, string>)
    await expect(fetchResult(ref)).resolves.toEqual({ state: 'pending' })
  })

  it('waits without the facts that identify the lot', async () => {
    const fetch = portal({})
    await expect(fetchResult({ ...ref, caseNumber: '' })).resolves.toEqual({ state: 'pending' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('throws on an unreadable search and pauses when rate limited', async () => {
    portal({ search: '<h1>Wartung</h1>' })
    await expect(fetchResult(ref)).rejects.toThrow('not a complete result list')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })))
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })
})
