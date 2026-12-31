import type { Auction, CrawlResult } from '~/types/auction'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { PLATFORM_ID, CA_BASE, COUNTRY, CA_REGIONS } from './constants'
import { fetchAllListings, htmlFetch } from './list'
import { applyDetail, parsePropertyPage } from './detail'
import { fetchResult } from './result'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  const { auctions, total, complete } = await fetchAllListings(PLATFORM_ID)
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: CA_BASE,
    country: COUNTRY,
    regions: CA_REGIONS,
    totalReported: total,
    auctions,
    complete,
  })
}

async function enrichOne(auction: Auction): Promise<void> {
  // Host-anchored: the URL comes from crawled data, fetch only our source.
  if (!auction.detailUrlUpstream?.startsWith(`${CA_BASE}/property/`)) return
  const html = await htmlFetch(auction.detailUrlUpstream)
  await archiveDetailCapture(
    Buffer.from(html, 'utf8'),
    {
      platform: auction.platform,
      country: auction.country,
      region: auction.region,
      externalId: auction.externalId,
      caseNumber: auction.caseNumber,
      authority: auction.authority,
    },
    auction.detailUrlUpstream,
    new Date().toISOString(),
  )
  applyDetail(auction, parsePropertyPage(html))
}

export const ontarioTaxSalesCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Ontario Tax Sales (Kanada)',
  baseUrl: CA_BASE,
  country: COUNTRY,
  regions: CA_REGIONS,
  crawl,
  enrichOne,
  fetchResult,
}
