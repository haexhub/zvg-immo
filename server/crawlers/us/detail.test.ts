import { describe, expect, it } from 'vitest'
import { applyDetail, parseDetail } from './detail'
import { mapRow, type RawRow } from './list'

const ROW: RawRow = {
  AuctionID: 1331025,
  Asset_Title: '***POSTPONED***Lafourche Parish, LA Sheriff Sale: 301 HIGHLAND OAKS AVE',
  ActualCloseTime: '2027-01-13T12:00:00',
  MinimumBid: 1,
  CurrentBidString: 'Pending',
  DebtAmount: null,
  CourtCase: '117987',
  SheriffNumber: null,
  Defendant: null,
  Plaintiff: null,
  Township: null,
  Attorney: null,
  Address: '301 HIGHLAND OAKS AVE',
  IsPostponedOrStayed: false,
}

/** Trimmed markup of /auction/index/<id>. */
const HTML = `
<img src="https://publicresources.bid4assets.com/mainimages/MainImage_1_badge.jpg" id="mainImage" />
<div class="item-specifics-table"><table><tbody>
  <tr><td><strong>Address</strong></td><td>301 HIGHLAND OAKS AVE<br />GRAY, LA 70359</td></tr>
</tbody></table></div>
<div class="item-specifics-table"><table><tbody>
  <tr><td><strong>Address</strong></td><td>301 HIGHLAND OAKS AVE</td></tr>
  <tr><td><strong>Appraised Value</strong></td><td>$150,000.00</td></tr>
  <tr><td><strong>Property Description</strong></td><td>LOT 4, BLOCK 2, HIGHLAND OAKS</td></tr>
</tbody></table></div>
<table><tr><td><a href="https://publicresources.bid4assets.com/duediligence/DD_111.pdf">Appraisal Report.pdf [PDF]</a></td></tr></table>
<div class="duediligence-gallery"><figure>
  <a href="https://publicresources.bid4assets.com/duediligence/DD_full.jpg"><img src="https://publicresources.bid4assets.com/duediligence/DD_abc_Resized.jpg" /></a>
</figure></div>`

describe('us-bid4assets detail', () => {
  it('adds full address, appraisal, photos and documents to the list row', () => {
    const auction = mapRow(ROW, [], 'us-bid4assets')
    expect(auction.title).toBe('Lafourche Parish, LA Sheriff Sale: 301 HIGHLAND OAKS AVE')
    expect(auction.address).toBe('301 HIGHLAND OAKS AVE, Lafourche Parish, LA')
    expect(auction.startingBid).toBeNull()

    applyDetail(auction, parseDetail(HTML))
    expect(auction.address).toBe('301 HIGHLAND OAKS AVE, GRAY, LA 70359')
    expect(auction.marketValue).toBe(150_000)
    expect(auction.description).toContain('Property description: LOT 4, BLOCK 2')
    expect(auction.photoUrls).toEqual(['https://publicresources.bid4assets.com/duediligence/DD_full.jpg'])
    expect(auction.attachments.map((a) => a.label)).toEqual(['Appraisal Report.pdf'])
    expect(auction.pdfUrl).toBe('https://publicresources.bid4assets.com/duediligence/DD_111.pdf')
  })
})
