import type { CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { COUNTRY, PLATFORM_ID, RO_BASE, RO_REGIONS } from './constants'
import { fetchAllListings } from './list'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  const { auctions, complete } = await fetchAllListings()
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: RO_BASE,
    country: COUNTRY,
    regions: RO_REGIONS,
    totalReported: auctions.length,
    auctions,
    complete,
  })
}

export const repesCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'REPES – executori judecătorești (Rumänien)',
  baseUrl: RO_BASE,
  country: COUNTRY,
  regions: RO_REGIONS,
  crawl,
  resultsUnavailable: 'Das Register nennt keine Zuschläge: auch abgelaufene Termine bleiben als aktiv gelistet.',
}
