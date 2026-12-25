import { describe, expect, it } from 'vitest'
import { parseAuctionsHtml } from './list'

// Real markup captured from https://www.zvg-portal.de (2026-08-13, land_abk=sn) —
// the portal renders Amtsgericht/Objekt-Lage/Verkehrswert in <strong> tags now,
// not the <b> tags the parser used to expect.
const STRONG_CHUNK = `<!--Aktenzeichen--->
		<TR><TD vAlign=top align=left ><nobr>Aktenzeichen&nbsp;&nbsp;</nobr></td><td vAlign=center align=left><strong>
		<a aria-label='Zwangsversteigerung Detailansicht' target=blank_ href=index.php?button=showZvg&zvg_id=40685&land_abk=sn>
		<nobr>0525 K 0116/2024&nbsp;(Detailansicht)</nobr></a></strong>&nbsp;</td>
		<TD vAlign=top align=right ><nobr>(letzte Aktualisierung 12-03-2026 14:27)</nobr></td></tr>
		<!--Amtsgericht--->
		<TR><TD vAlign=top align=left >Amtsgericht</td><td vAlign=center align=left  colspan=2><strong>Dresden in Sachsen</strong></td></tr>
		<TR ><TD vAlign=top align=left >Objekt/Lage</td><td vAlign=center align=left colspan=2><strong>Einfamilienhaus<!--Lage--->:</strong> G&ouml;ppersdorfer Stra&szlig;e 11c, 01819 Bahretal</td></tr>
  		<TR><TD vAlign=top align=left ><nobr>Verkehrswert in &#128;&nbsp;</nobr></td><td vAlign=center align=left  colspan=2><strong><p>95.000,00</p></strong></td></tr>
		<TR><TD vAlign=top align=left >Termin</td><td vAlign=center align=left
				colspan=2>Montag, 17. August 2026, 08:45 Uhr</td></tr><tr><td  colspan=3><hr></td></tr>
`

// Same fields, old <b> markup — kept working so historic/cached captures still parse.
const B_CHUNK = STRONG_CHUNK.replace(/<strong>/g, '<b>').replace(/<\/strong>/g, '</b>')

describe('parseAuctionsHtml', () => {
  it('extracts authority/title/address/market value from <strong>-tagged markup', () => {
    const { auctions } = parseAuctionsHtml(STRONG_CHUNK, 'sn', 'zvg-portal')
    expect(auctions).toHaveLength(1)
    const auction = auctions[0]!
    expect(auction.externalId).toBe('40685')
    expect(auction.caseNumber).toBe('0525 K 0116/2024')
    expect(auction.authority).toBe('Dresden')
    expect(auction.title).toBe('Einfamilienhaus')
    expect(auction.address).toBe('Göppersdorfer Straße 11c, 01819 Bahretal')
    expect(auction.marketValueEur).toBe(95000)
    expect(auction.cancelled).toBe(false)
  })

  it('still extracts the same fields from legacy <b>-tagged markup', () => {
    const { auctions } = parseAuctionsHtml(B_CHUNK, 'sn', 'zvg-portal')
    expect(auctions).toHaveLength(1)
    const auction = auctions[0]!
    expect(auction.authority).toBe('Dresden')
    expect(auction.title).toBe('Einfamilienhaus')
    expect(auction.address).toBe('Göppersdorfer Straße 11c, 01819 Bahretal')
    expect(auction.marketValueEur).toBe(95000)
  })

  it('scopes the Aktenzeichen fallback id by Land and court when there is no zvg_id', () => {
    const withoutLink = STRONG_CHUNK.replace(/<a [^>]*>([\s\S]*?)<\/a>/, '$1')
    const otherCourt = withoutLink.replace('Dresden in Sachsen', 'Leipzig in Sachsen')
    const { auctions } = parseAuctionsHtml(withoutLink + otherCourt, 'sn', 'zvg-portal')
    expect(auctions.map((a) => a.externalId)).toEqual([
      'az:sn:Dresden:0525 K 0116/2024',
      'az:sn:Leipzig:0525 K 0116/2024',
    ])
  })
})

describe('parseAuctionsHtml value cell with pasted Word markup', () => {
  it('reads past nested closing tags up to the Termin row', () => {
    const html =
      '<!--Aktenzeichen---><tr><td><a href=index.php?button=showZvg&zvg_id=1&land_abk=rp><nobr>0003 K 0072/2024</nobr></a></td></tr>' +
      '<TR><TD>Verkehrswert in &#128;</TD><td><strong><p><strong>Lfd. Nr. 1 Verkehrswert:</strong> 111.000,00 &euro;</p>' +
      '<p><strong>Lfd. Nr. 2 Verkehrswert:</strong> 144.000,00 &euro;</p></strong></td></tr>' +
      '<TR><TD>Termin</TD><td><strong>Freitag, 08. Januar 2027, 09:00 Uhr</strong></td></tr>'
    expect(parseAuctionsHtml(html, 'rp', 'zvg-portal').auctions[0]?.marketValueEur).toBe(255000)
  })
})
