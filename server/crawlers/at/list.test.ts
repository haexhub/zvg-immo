import { describe, expect, it } from 'vitest'
import { parseListingHtml } from './list'

const row = (unid: string, status: string): string =>
  `<tr><td>1</td><td data-sort="15.01.2027"><a href="alldoc/${unid}!OpenDocument">${status}</a></td>` +
  '<td>1160 Wien Musterstraße 1<br>Eigentumswohnung</td><td>Wohnung</td></tr>'

describe('parseListingHtml', () => {
  it('skips proceeds distribution hearings and counts them out', () => {
    const html =
      '<span id="treffer">2</span><table class="table"><tbody>' +
      row('aa11', 'Versteigerung (15.01.2027)') +
      row('bb22', 'Meistbotsverteilung (25.01.2027)') +
      '</tbody></table>'
    const result = parseListingHtml(html, 'wien', 'at-edikte')
    expect(result.auctions.map((a) => a.externalId)).toEqual(['aa11'])
    expect(result.totalReported).toBe(1)
  })
})
