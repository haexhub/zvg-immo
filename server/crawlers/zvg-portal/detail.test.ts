import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { zvgPortalCrawler } from './index'
import { parseGrundbuchLandAreaSqm } from './land-area'

vi.mock('~/server/utils/fetch-archive', () => ({ archiveDetailCapture: vi.fn() }))

const auction = {
  platform: 'zvg-portal',
  externalId: '40685',
  detailUrlUpstream: 'https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=40685&land_abk=sn',
  attachments: [],
} as unknown as Auction

const DETAIL_HTML = '<html><body><table><tr><td>Beschreibung:</td><td>Einfamilienhaus mit Garten</td></tr></table></body></html>'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('zvg-portal enrichOne', () => {
  it('retries a dropped connection and the bare `error` body the portal sends under load', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }))
      .mockResolvedValueOnce(new Response('error'))
      .mockResolvedValueOnce(new Response(DETAIL_HTML))
    vi.stubGlobal('fetch', fetchMock)
    const target = { ...auction }

    const done = zvgPortalCrawler.enrichOne!(target)
    await vi.advanceTimersByTimeAsync(5_000)
    await done

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(target.description).toBe('Einfamilienhaus mit Garten')
  })

  it('surfaces the real failure reason instead of a bare "detail fetch failed"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed', { cause: { code: 'ETIMEDOUT' } }) }))

    const target = { ...auction, sourceLandAreaSqm: 1220 }
    const done = zvgPortalCrawler.enrichOne!(target).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(5_000)

    expect(await done).toMatchObject({ message: expect.stringContaining('fetch failed (ETIMEDOUT)') })
    expect(target.sourceLandAreaSqm).toBe(1220)
  })

  it('names every document as the PDF it is, also when the court left out the file ending', async () => {
    const row = (id: string, name: string) =>
      `<tr><td>Gutachten:</td><td><a href="?button=showAnhang&land_abk=ni&file_id=${id}&zvg_id=13720">${name}</a> <span>616 kB</span></td></tr>`
    const html = `<table>${row('1', '8 K 26')}${row('2', 'Gutachten1.PDF')}${row('3', '')}</table>`
    vi.stubGlobal('fetch', vi.fn(async () => new Response(html)))
    const target = { ...auction }

    await zvgPortalCrawler.enrichOne!(target)

    expect(target.attachments.map((a) => a.filename)).toEqual(['8 K 26.pdf', 'Gutachten1.PDF', '3.pdf'])
  })

  it('does not retry a 4xx', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)

    const done = zvgPortalCrawler.enrichOne!({ ...auction }).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(5_000)

    expect(await done).toMatchObject({ message: expect.stringContaining('HTTP 404') })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

function detailHtml(grundbuch: string, objekt = '<strong>Zweifamilienhaus:</strong> Wendalinusstra&szlig;e 3, 66629 Freisen'): string {
  return (
    '<table><tr><td>Grundbuch:</td><td>' + grundbuch + '</td></tr>' +
    '<tr><td>Objekt/Lage:</td><td>' + objekt + '</td></tr></table>'
  )
}

describe('parseGrundbuchLandAreaSqm', () => {
  const ROW = '<p>Flur 06; Flurst&uuml;ck 6/2; Geb&auml;ude- und Freifl&auml;che, Wohnen, Wendalinusstra&szlig;e; 1220 m&sup2;</p>'

  it('reads the plot size from the Grundbuch row (saarland 0018 K 0010/2025)', () => {
    const html = detailHtml('<p>Grundbuch von Haupersweiler Blatt 1484</p><p>Laufende Nr. 1 des Bestandsverzeichnisses</p>' + ROW)
    expect(parseGrundbuchLandAreaSqm(html)).toBe(1220)
  })

  it('sums several Flurstück rows and understands thousands separators and hectares', () => {
    const html = detailHtml(
      '<p>Flur 1; Flurstück 3; Gebäude- und Freifläche; 1.220 m²</p><p>Flur 1; Flurstück 4; Landwirtschaftsfläche; 0,5 ha</p>',
    )
    expect(parseGrundbuchLandAreaSqm(html)).toBe(6220)
  })

  it('ignores lines without a Flurstück size', () => {
    expect(parseGrundbuchLandAreaSqm(detailHtml('<p>Grundbuch von X Blatt 1</p>'))).toBeNull()
  })

  it('does not book the parcel of a Wohnungs-/Teileigentum as the unit\'s land', () => {
    const html = detailHtml('<p>Wohnungsgrundbuch von X Blatt 9</p>' + ROW)
    expect(parseGrundbuchLandAreaSqm(html)).toBeNull()
  })

  it('does not book the parcel for an Eigentumswohnung or a Garage', () => {
    expect(parseGrundbuchLandAreaSqm(detailHtml(ROW, '<strong>Eigentumswohnung:</strong> Weg 1'))).toBeNull()
    expect(parseGrundbuchLandAreaSqm(detailHtml(ROW, '<strong>Garage:</strong> Weg 1'))).toBeNull()
  })

  it('is null for a page without a Grundbuch row', () => {
    expect(parseGrundbuchLandAreaSqm(DETAIL_HTML)).toBeNull()
  })
})

describe('zvg-portal enrichOne land area', () => {
  it('stores the Grundbuch plot size as the structured source value', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(detailHtml('<p>Flur 06; Flurstück 6/2; Gebäude- und Freifläche; 1220 m²</p>'))))
    const target = { ...auction }
    await zvgPortalCrawler.enrichOne!(target)
    expect(target.sourceLandAreaSqm).toBe(1220)
  })

  it('clears a previous source value when a successful fetch excludes the parcel', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(detailHtml('<p>Wohnungsgrundbuch von X Blatt 9</p>'))))
    const target = { ...auction, sourceLandAreaSqm: 1220 }
    await zvgPortalCrawler.enrichOne!(target)
    expect(target.sourceLandAreaSqm).toBeNull()
  })
})
