import type { CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { PLATFORM_ID, SI_BASE, COUNTRY, SI_REGIONS } from './constants'
import { fetchAllListings } from './list'
import { enrichOne } from './detail'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  const { auctions, total, complete } = await fetchAllListings(PLATFORM_ID)
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: SI_BASE,
    country: COUNTRY,
    regions: SI_REGIONS,
    totalReported: total,
    auctions,
    complete,
  })
}

export const sodneDrazbeCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Portal sodnih dražb (Slowenien)',
  baseUrl: SI_BASE,
  country: COUNTRY,
  regions: SI_REGIONS,
  crawl,
  enrichOne,
  resultsUnavailable: 'Ergebnisse sehen nur die Bieter (Stand 31.12.2026).',
}
