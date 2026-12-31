import { describe, expect, it } from 'vitest'
import { parseSkNotice } from './notice'
import { skNoticePage } from './test-fixtures'

describe('parseSkNotice', () => {
  it('reads number, type, opening time, subject, related notices and documents', () => {
    const html = skNoticePage({ related: ['cc33'], pdfs: ['Oznamenie o drazbe.pdf'] })
    expect(parseSkNotice(html)).toEqual({
      number: '1417/2026',
      type: 'Oznámenie o dražbe',
      opensAt: '2026-12-30T11:00:00',
      subject: 'Nehnuteľná vec',
      related: ['cc33'],
      documents: [{ url: 'https://www.notar.sk/listina/?actId=aa11&documentId=d1&filename=Oznamenie%20o%20drazbe.pdf', filename: 'Oznamenie o drazbe.pdf' }],
    })
  })

  it('throws on a page that is no notice', () => {
    expect(() => parseSkNotice('<html><body>Stránka sa nenašla</body></html>')).toThrow(/not a notice page/)
  })
})
