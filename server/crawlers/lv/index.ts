import type { CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { PLATFORM_ID, LV_BASE, COUNTRY, LV_REGIONS } from './constants'
import { fetchAllListings } from './list'
import { enrichOne } from './detail'
import { fetchResult } from './result'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  const { auctions, total, complete } = await fetchAllListings(PLATFORM_ID)
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: LV_BASE,
    country: COUNTRY,
    regions: LV_REGIONS,
    totalReported: total,
    auctions,
    complete,
  })
}

export const eizsolesCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Elektronisko izsoļu vietne (Lettland)',
  baseUrl: LV_BASE,
  country: COUNTRY,
  regions: LV_REGIONS,
  crawl,
  enrichOne,
  fetchResult,
}
