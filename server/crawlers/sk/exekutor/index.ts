import type { CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../../types'
import { COUNTRY, SK_REGIONS } from '../constants'
import { EXEKUTOR_PLATFORM_ID, OV_ORIGIN } from './constants'
import { fetchAllListings } from './list'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  const auctions = await fetchAllListings()
  return createCrawlResult({
    platform: EXEKUTOR_PLATFORM_ID,
    source: OV_ORIGIN,
    country: COUNTRY,
    regions: SK_REGIONS,
    totalReported: auctions.length,
    auctions,
  })
}

export const exekutorSkCrawler: PlatformCrawler = {
  id: EXEKUTOR_PLATFORM_ID,
  name: 'Obchodný vestník – exekútorské dražby (Slowakei)',
  baseUrl: OV_ORIGIN,
  country: COUNTRY,
  regions: SK_REGIONS,
  crawl,
  resultsUnavailable: 'Das Amtsblatt veröffentlicht Ankündigungen und Absagen, aber keine Zuschläge von Gerichtsvollzieher-Versteigerungen.',
}
