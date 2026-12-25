import { describe, expect, it } from 'vitest'
import { applyDetail, parsePropertyPage } from './detail'
import { mapPin } from './list'

/** Trimmed markup of an open /property/ page. */
const PAGE = `
<div class="prop__meta">
  <span class="prop__meta-item">Tender</span>
  <span class="prop__meta-item">Closes Jan 20, 2027, 3:00 PM ET</span>
</div>
<section class="prop__gallery" data-prop-gallery="[&quot;https:\\/\\/www.ontariotaxsales.ca\\/a.jpg&quot;,&quot;https:\\/\\/www.ontariotaxsales.ca\\/b.jpg&quot;]"></section>
<dl class="facts-grid">
  <div class="fact"><dt>Assessed value</dt><dd>$10,700.00</dd></div>
  <div class="fact"><dt>Property type</dt><dd>Vacant land</dd></div>
  <div class="fact"><dt>Land size</dt><dd>1.00AC 200.00FR</dd></div>
</dl>`

describe('ontariotaxsales detail', () => {
  it('adds facts, photos and closing time', () => {
    const auction = mapPin({
      title: 'Muskoka Rd, Torrance', url: 'https://www.ontariotaxsales.ca/property/x-2027-01-20-1/', muni: 'X',
      lat: null, lng: null, tender: 100, assessed: null, closes_ts: 1800403200, muni_ref: null,
      image: null, image_count: null, locked: 0,
    }, 'ca-ontariotaxsales')
    applyDetail(auction, parsePropertyPage(PAGE))

    expect(auction.marketValue).toBe(10700)
    expect(auction.sourceLandAreaSqm).toBe(4047)
    expect(auction.photoUrls).toEqual(['https://www.ontariotaxsales.ca/a.jpg', 'https://www.ontariotaxsales.ca/b.jpg'])
    expect(auction.auctionDateIso).toBe('2027-01-20T15:00:00')
    expect(auction.description).toContain('Property type: Vacant land')
  })

  it('leaves a members-only page without facts', () => {
    expect(parsePropertyPage('<section class="prop__gallery is-locked"></section>')).toEqual({
      facts: {}, photoUrls: [], closingTime: null,
    })
  })
})
