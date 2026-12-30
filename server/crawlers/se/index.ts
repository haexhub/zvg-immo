import type { CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { PLATFORM_ID, SE_BASE, COUNTRY, SE_REGIONS, regionNameForRegionCode } from './constants'
import { fetchAllListings, fetchListingById } from './list'
import { fetchResult } from './result'

async function crawl(opts: CrawlOptions): Promise<CrawlResult> {
  const { auctions, total, complete } = await fetchAllListings(PLATFORM_ID, opts.region)
  const regionName = regionNameForRegionCode(opts.region)
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: SE_BASE,
    country: COUNTRY,
    regions: regionName ? [{ code: opts.region, name: regionName }] : SE_REGIONS,
    totalReported: total,
    auctions,
    complete,
  })
}

export const kronofogdenCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Auktionstorget Kronofogden (Schweden)',
  baseUrl: SE_BASE,
  country: COUNTRY,
  regions: SE_REGIONS,
  crawl,
  fetchResult,
  findOne: (externalId) => fetchListingById(externalId, PLATFORM_ID),
}
