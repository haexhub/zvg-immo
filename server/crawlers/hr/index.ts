import type { CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { COUNTRY, HR_BASE, HR_REGIONS, PLATFORM_ID } from './constants'
import { enrichOne } from './detail'
import { fetchAllListings } from './list'
import { fetchResult } from './result'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  // The two lists and the CSV must succeed; a Licitator page may fail.
  const { auctions, complete } = await fetchAllListings()
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: HR_BASE,
    country: COUNTRY,
    regions: HR_REGIONS,
    totalReported: auctions.length,
    auctions,
    complete,
  })
}

export const finaCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'FINA Očevidnik (Kroatien)',
  baseUrl: HR_BASE,
  country: COUNTRY,
  regions: HR_REGIONS,
  crawl,
  enrichOne,
  fetchResult,
}
