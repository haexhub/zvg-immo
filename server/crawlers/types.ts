import type { Auction, CrawlResult } from '~/types/auction'
import type { FetchedResult } from '~/types/auction-result'
import { normalizeAuctionDescriptions } from '~/server/utils/description-normalization'

interface CrawlResultInput {
  platform: string
  source: string
  country: string
  regions: readonly RegionInfo[]
  totalReported: number | null
  auctions: Auction[]
  /** False when the walk stopped early (failed page, page cap). The platform
   *  is then left out of platformsSucceeded, because crawl-state.ts reads
   *  every listing missing from a "successful" run as gone and hides it. */
  complete?: boolean
}

export function createCrawlResult(input: CrawlResultInput): CrawlResult {
  normalizeAuctionDescriptions(input.auctions)
  return {
    platform: input.platform,
    source: input.source,
    countries: [input.country],
    regions: input.regions.map((r) => r.name),
    fetchedAt: new Date().toISOString(),
    platformsSucceeded: input.complete === false ? [] : [input.platform],
    totalReported: input.totalReported,
    auctions: input.auctions,
  }
}

export interface RegionInfo {
  /** Internal region code as used by the platform (e.g. 'sn' for Sachsen).
   *  Use 'all' when the platform does not expose a sub-region filter. */
  code: string
  /** Human-readable region name (e.g. 'Sachsen', 'Madrid'). */
  name: string
}

export interface CrawlOptions {
  /** Region code within the platform's country. Use 'all' for platforms
   *  that don't subdivide. */
  region: string
  immobilienOnly?: boolean
  enrichDetails?: boolean
}

/** The stored auction a result is asked for. The optional fields serve sources
 *  that publish outcomes as separate notices. */
export interface ResultRef {
  externalId: string
  detailUrl: string
  /** Day of the auction, "YYYY-MM-DD". */
  day?: string | null
  region?: string
  authority?: string
  caseNumber?: string
  title?: string | null
  address?: string | null
  description?: string | null
}

/**
 * A single auction-source platform. Each crawler is bound to exactly one
 * country; a country may be served by multiple crawlers in the future.
 */
export interface PlatformCrawler {
  /** Stable machine id, used to tag auctions with their source. */
  id: string
  /** Human-readable name shown in the UI. */
  name: string
  /** Public URL of the platform — used for attribution and as a fallback. */
  baseUrl: string
  /** ISO 3166-1 alpha-2 country code, lowercase ('de', 'es', 'at', ...). */
  country: string
  /** Sub-regions this crawler can serve. National-only platforms expose a
   *  single entry with code='all'. */
  regions: readonly RegionInfo[]
  crawl(opts: CrawlOptions): Promise<CrawlResult>
  /** Enrich a single already-listed auction in place with its detail-page data
   *  (description, attachments, …). Lets the enrich task fetch detail only for
   *  auctions not yet in the extraction cache, instead of re-enriching every
   *  listing on every run (which would hammer the upstream portals). Optional —
   *  a crawler that can't enrich one item in isolation omits it. */
  enrichOne?(auction: Auction): Promise<void>
  /** Set when the portal allows so few requests that an enrich run for it
   *  alone must take one auction at a time. */
  enrichSerially?: boolean
  /** Optional fast path for permalink/detail pages whose snapshot entry has
   *  not been written yet. Returns one fully mapped listing without crawling
   *  the whole region. */
  findOne?(externalId: string): Promise<Auction | null>
  /** Outcome of an ended auction, read from its stored detail page or found
   *  by what is stored about the auction. */
  fetchResult?(ref: ResultRef): Promise<FetchedResult>
  /** Fewer result fetches per run, for a portal that blocks on many requests. */
  resultsPerRun?: number
  /** Why this source can never tell an outcome. Set instead of fetchResult. */
  resultsUnavailable?: string
}
