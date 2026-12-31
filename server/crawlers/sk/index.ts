import type { CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { COUNTRY, PLATFORM_ID, SK_BASE, SK_REGIONS } from './constants'
import { enrichOne } from './detail'
import { fetchAllListings } from './list'
import { fetchResult } from './result'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  // Any failed page fails the crawl, so a result is always complete.
  const auctions = await fetchAllListings()
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: SK_BASE,
    country: COUNTRY,
    regions: SK_REGIONS,
    totalReported: auctions.length,
    auctions,
  })
}

export const notarSkCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Notársky register dražieb (Slowakei)',
  baseUrl: SK_BASE,
  country: COUNTRY,
  regions: SK_REGIONS,
  crawl,
  enrichOne,
  enrichSerially: true,
  fetchResult,
}
