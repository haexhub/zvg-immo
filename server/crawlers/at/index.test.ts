import { afterEach, describe, expect, it, vi } from 'vitest'
import { atEdikteCrawler } from './index'

const row = (unid: string, status: string): string =>
  `<tr><td>1</td><td data-sort="15.01.2027"><a href="alldoc/${unid}!OpenDocument">${status}</a></td>` +
  '<td>1160 Wien Musterstraße 1<br>Eigentumswohnung</td><td>Wohnung</td></tr>'
const detail = (label: string, value: string): string =>
  `<div class="row"><span class="col-sm-3">${label}:</span><p class="col-sm-9">${value}</p></div>`

describe('at-edikte crawl', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('drops a postponed proceeds distribution, which the list does not name as one', async () => {
    const list =
      '<span id="treffer">2</span><table class="table"><tbody>' +
      row('aa11', 'Verschiebung (von 01.01.2027 auf 15.01.2027)') +
      row('bb22', 'Verschiebung (von 02.01.2027 auf 15.01.2027)') +
      '</tbody></table>'
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('aa11')) return new Response(detail('Schätzwert', '100.000,00 EUR'))
      if (url.includes('bb22')) return new Response(detail('Meistbot', '12.200,00 EUR'))
      return new Response(list)
    }))

    const result = await atEdikteCrawler.crawl({ region: 'wien', enrichDetails: false })

    expect(result.auctions.map((a) => a.externalId)).toEqual(['aa11'])
    expect(result.totalReported).toBe(1)
  })
})
