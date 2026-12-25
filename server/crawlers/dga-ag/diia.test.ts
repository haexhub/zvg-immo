import { describe, expect, it } from 'vitest'
import type { Auction } from '~/types/auction'
import { applyDiiaDetail } from './diia'

const HTML = `
<span id="wrapper-value-estateTitle" data-test-id="value_estateTitle">Leerstehendes Einfamilienhaus</span>
<span data-test-id="value_realtySize">2.093 m², lt. Grundbuchangabe.</span>
<span data-test-id="value_constructYear">geschätzt vor 1900</span>
<span data-test-id="value_habitableSurface"></span>
<div data-test-id="value_summary">Zum Aufruf kommt ein Haus.<br />
<br />
Keine Heizung vorhanden.</div>
<ul>
  <li class="swiper-slide" data-src="workspace/picture_upload/1/upload_picture_a.jpg"></li>
  <li class="swiper-slide" data-src="workspace/picture_upload/1/upload_picture_b.jpg"></li>
</ul>
<a href="./download.php?type=pdfDocument&amp;pdf=objectDocument&amp;file=1_2_Lageskizze.pdf">Lageskizze</a>
<script>$('#x').html(moment('2027-01-12 11:00:00').fromNow());</script>
`

describe('applyDiiaDetail', () => {
  it('reads facts, gallery, documents and the end of bidding', () => {
    const auction = { externalId: 'I27-01-006', thumbnailUrl: null, attachments: [] } as unknown as Auction
    applyDiiaDetail(auction, HTML)
    expect(auction.sourceLandAreaSqm).toBe(2093)
    expect(auction.sourceLivingAreaSqm).toBeUndefined()
    expect(auction.description).toContain('Keine Heizung vorhanden.\nBaujahr: geschätzt vor 1900')
    expect(auction.photoUrls).toHaveLength(2)
    expect(auction.photoUrls![0]).toBe('https://www.diia.de/workspace/picture_upload/1/upload_picture_a.jpg')
    expect(auction.auctionDateIso).toBe('2027-01-12T11:00:00.000Z')
    expect(auction.attachments[0]).toMatchObject({ filename: '1_2_Lageskizze.pdf', label: 'Lageskizze' })
  })
})
