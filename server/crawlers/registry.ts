import type { Auction, CrawlResult } from '~/types/auction'
import { markCountryBusy } from '../utils/crawl-activity'
import { MULTI_PLATFORM, isAllScope } from '~/lib/auction-constants'
import { deriveMarketValuesEur } from '../utils/exchange-rate'
import { COUNTRY_NAMES } from '../utils/countries'
import { getPool } from '../utils/db'
import { normalizeAuctionDescriptions } from '../utils/description-normalization'
import {
  DEFAULT_ENABLED_COUNTRIES,
  getEnabledCountries as getStoredEnabledCountries,
} from '../utils/app-settings'
import type { CrawlOptions, PlatformCrawler, RegionInfo } from './types'
import { dedupeRegionAuctions } from './dedupe'
import { zvgPortalCrawler } from './zvg-portal'
import { boeCrawler } from './boe'
import { zvbawuCrawler } from './zvbawu'
import { mvZvgcomCrawler } from './mv-zvgcom'
import { atEdikteCrawler } from './at'
import { bidditCrawler } from './biddit'
import { agiCrawler } from './agi'
import { plKomornikCrawler } from './pl'
import { czPortaldrazebCrawler } from './cz'
import { mnvCrawler } from './hu'
import { eaukcionaiCrawler } from './lt'
import { pravosudijeCrawler } from './ba'
import { kronofogdenCrawler } from './se'
import { huutokaupatCrawler } from './fi'
import { tvangsauktionerCrawler } from './dk'
import { licitorCrawler } from './fr'
import { avoventesCrawler } from './fr-avoventes'
import { syslumennCrawler } from './is'
import { ontarioTaxSalesCrawler } from './ca'
import { oksjonikeskusCrawler } from './ee'
import { eizsolesCrawler } from './lv'
import { eLeiloesCrawler } from './pt'
import { sodneDrazbeCrawler } from './si'
import { eauction24Crawler } from './gr'
import { auctionHouseCrawler } from './gb'
import { bid4assetsCrawler } from './us'
import { zaporiCrawler } from './bg'
import { dgaAgCrawler } from './dga-ag'
import { kipCrawler } from './kip'
import { bimaCrawler } from './bima'
import { bulgarianHouseCrawler } from './bulgarianhouse'
import { aloCrawler } from './alo'
import { bcpeaCrawler } from './bcpea'
import { finaCrawler } from './hr'
import { notarSkCrawler } from './sk'
import { repesCrawler } from './ro'
import { exekutorSkCrawler } from './sk/exekutor'

/**
 * All registered platform crawlers. Adding a new platform is purely additive:
 * 1. Implement the PlatformCrawler interface in server/crawlers/<name>/.
 * 2. Append it here.
 * Multiple platforms may share the same {country, region} (e.g. the joint
 * Bund-Länder portal + a state-specific portal for one Bundesland). Crawls
 * dispatch to every registered platform for the region and merge results.
 */
export const platforms: readonly PlatformCrawler[] = [
  zvgPortalCrawler,
  boeCrawler,
  zvbawuCrawler,
  mvZvgcomCrawler,
  atEdikteCrawler,
  bidditCrawler,
  agiCrawler,
  plKomornikCrawler,
  czPortaldrazebCrawler,
  mnvCrawler,
  eaukcionaiCrawler,
  pravosudijeCrawler,
  kronofogdenCrawler,
  huutokaupatCrawler,
  tvangsauktionerCrawler,
  licitorCrawler,
  avoventesCrawler,
  syslumennCrawler,
  ontarioTaxSalesCrawler,
  oksjonikeskusCrawler,
  eizsolesCrawler,
  eLeiloesCrawler,
  sodneDrazbeCrawler,
  eauction24Crawler,
  auctionHouseCrawler,
  bid4assetsCrawler,
  zaporiCrawler,
  dgaAgCrawler,
  kipCrawler,
  bimaCrawler,
  bulgarianHouseCrawler,
  aloCrawler,
  bcpeaCrawler,
  finaCrawler,
  notarSkCrawler,
  repesCrawler,
  exekutorSkCrawler,
] as const

export interface RegionEntry extends RegionInfo {
  country: string
  /** All platforms that serve this {country, region}. Multiple entries when
   *  several portals overlap (e.g. zvg-portal + zvbawü for Baden-Württemberg). */
  platforms: Array<{ id: string; name: string }>
}

export interface CountryEntry {
  /** ISO 3166-1 alpha-2, lowercase. */
  code: string
  /** Localised display name (German). */
  name: string
  regions: RegionEntry[]
}

/**
 * Countries actively crawled/shown. The default is used without Postgres and
 * on fresh installs; the admin UI persists overrides in app_settings. Paused
 * countries keep their raw data, crawl history, watchlists and permalinks, but
 * stop being scheduled, served or surfaced in discovery.
 */
let enabledCountries = new Set<string>(DEFAULT_ENABLED_COUNTRIES)
let enabledCountriesLoaded = false
let enabledCountriesLoad: Promise<string[]> | null = null
let enabledCountriesRevision = 0

function registeredCountryCodes(): Set<string> {
  return new Set(platforms.map((platform) => platform.country))
}

export function getEnabledCountryCodes(): string[] {
  return [...enabledCountries]
}

/** Applies a validated admin setting immediately to every synchronous registry
 * consumer. Unknown/removed crawler codes are ignored defensively. */
export function configureEnabledCountries(countries: readonly string[]): string[] {
  const registered = registeredCountryCodes()
  enabledCountries = new Set(
    countries
      .map((country) => country.trim().toLowerCase())
      .filter((country) => registered.has(country)),
  )
  enabledCountriesLoaded = true
  enabledCountriesRevision++
  return getEnabledCountryCodes()
}

/** Lazily hydrates the synchronous registry switch from Postgres once per
 * process. Callers that already operate asynchronously use this before reading
 * listRegions()/isCountryEnabled(); without Postgres, defaults stay active. */
export async function ensureEnabledCountriesLoaded(): Promise<string[]> {
  if (enabledCountriesLoaded) return getEnabledCountryCodes()
  if (enabledCountriesLoad) return enabledCountriesLoad

  const revisionAtStart = enabledCountriesRevision
  enabledCountriesLoad = (async () => {
    const db = getPool()
    if (!db) {
      enabledCountriesLoaded = true
      return getEnabledCountryCodes()
    }
    try {
      const stored = await getStoredEnabledCountries(db)
      // An admin PUT may have completed while this read was in flight. Its
      // in-memory value is newer and must not be overwritten by the stale read.
      if (enabledCountriesRevision === revisionAtStart) {
        configureEnabledCountries(stored)
      }
      return getEnabledCountryCodes()
    } catch (err) {
      console.warn(`[crawler-registry] enabled countries could not be loaded: ${(err as Error).message}`)
      return getEnabledCountryCodes()
    } finally {
      enabledCountriesLoad = null
    }
  })()
  return enabledCountriesLoad
}

/** Whether a country is currently in scope for scheduling/discovery. Exported
 *  so callers outside the registry (e.g.
 *  the list-cache aggregate) can apply the same scope to on-disk data that
 *  predates a pause, without duplicating the allowlist. */
export function isCountryEnabled(country: string): boolean {
  return enabledCountries.has(country.toLowerCase())
}

function collectRegions(enabledOnly: boolean): RegionEntry[] {
  const byKey = new Map<string, RegionEntry>()
  for (const p of platforms) {
    if (enabledOnly && !enabledCountries.has(p.country)) continue
    for (const r of p.regions) {
      const key = `${p.country}:${r.code}`
      const existing = byKey.get(key)
      if (existing) {
        existing.platforms.push({ id: p.id, name: p.name })
      } else {
        byKey.set(key, {
          ...r,
          country: p.country,
          platforms: [{ id: p.id, name: p.name }],
        })
      }
    }
  }
  return [...byKey.values()].sort(
    (a, b) =>
      a.country.localeCompare(b.country) || a.name.localeCompare(b.name, 'de'),
  )
}

function groupCountries(regionsToGroup: RegionEntry[]): CountryEntry[] {
  const grouped = new Map<string, RegionEntry[]>()
  for (const r of regionsToGroup) {
    const arr = grouped.get(r.country) ?? []
    arr.push(r)
    grouped.set(r.country, arr)
  }
  return [...grouped.entries()]
    .map(([code, regions]) => ({
      code,
      name: COUNTRY_NAMES[code] ?? code.toUpperCase(),
      regions,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

export function listRegions(): RegionEntry[] {
  return collectRegions(true)
}

export function listCountries(): CountryEntry[] {
  return groupCountries(listRegions())
}

/** All implemented sources, including currently paused ones. Used by the
 * admin UI to present the complete configurable source catalog. */
export function listRegisteredCountries(): CountryEntry[] {
  return groupCountries(collectRegions(false))
}

export function getCrawlersForRegion(country: string, regionCode: string): PlatformCrawler[] {
  const c = country.toLowerCase()
  // Paused countries must never be crawled, even on the direct crawlSingle path
  // (e.g. a scoped /api/auctions request for a permalink to a paused country).
  // listRegions/crawlAll already skip them; this is the choke point for the
  // single-region path.
  if (!enabledCountries.has(c)) return []
  const r = regionCode.toLowerCase()
  if (isAllScope(r)) return platforms.filter((p) => p.country === c)
  return platforms.filter(
    (p) => p.country === c && p.regions.some((reg) => reg.code === r),
  )
}

/**
 * Crawl one region via every platform that owns it. When multiple platforms
 * cover the same {country, region}, their results are merged into a single
 * CrawlResult. Per-platform failures are logged but do not abort the whole
 * region (the surviving platforms' auctions are still returned).
 */
export async function crawlSingle(
  opts: CrawlOptions & { country: string },
): Promise<CrawlResult> {
  await ensureEnabledCountriesLoaded()
  const crawlers = getCrawlersForRegion(opts.country, opts.region)
  if (crawlers.length === 0) {
    throw new Error(
      `Kein Crawler für ${opts.country}/${opts.region} registriert`,
    )
  }
  const settled = await Promise.allSettled(crawlers.map((c) => c.crawl(opts)))
  const results: CrawlResult[] = []
  const succeeded: string[] = []
  for (const [i, s] of settled.entries()) {
    if (s.status === 'fulfilled') {
      results.push(s.value)
      // Trust the crawler's own verdict, not just "it didn't throw" — a
      // crawler can return normally after an incomplete run (pagination cut
      // short, one of several required endpoints failed) and reports that by
      // leaving itself out of its own platformsSucceeded.
      succeeded.push(...s.value.platformsSucceeded)
    } else {
      console.warn(
        `[crawlSingle] ${opts.country}/${opts.region} via ${crawlers[i]?.id}: ${(s.reason as Error).message}`,
      )
    }
  }
  if (results.length === 0) {
    // Every platform failed — surface the first error so the API layer can
    // decide whether it's a rate-limit (graceful degrade) or a real outage.
    const firstReject = settled.find((s) => s.status === 'rejected')
    throw firstReject ? (firstReject as PromiseRejectedResult).reason : new Error('all crawlers failed')
  }
  const auctions = dedupeRegionAuctions(results.flatMap((r) => r.auctions))
  await deriveMarketValuesEur(auctions)
  normalizeAuctionDescriptions(auctions)
  return {
    platform: results.length === 1 ? (results[0] as CrawlResult).platform : MULTI_PLATFORM,
    source: [...new Set(results.map((r) => r.source))].join(', '),
    countries: [opts.country],
    regions: [...new Set(results.flatMap((r) => r.regions))],
    fetchedAt: new Date().toISOString(),
    // Only the platforms that actually returned AND ran to completion. One
    // that threw, or that returned an incomplete run, must not be recorded as
    // successfully crawled, or crawl-state.ts would read its entire catalog
    // as disappeared and hide it from search.
    platformsSucceeded: succeeded,
    totalReported: results.reduce<number | null>(
      (sum, r) => (r.totalReported == null ? sum : (sum ?? 0) + r.totalReported),
      null,
    ),
    auctions,
  }
}

export interface CrawlAllOptions {
  immobilienOnly?: boolean
  enrichDetails?: boolean
  /** Restrict to one country (ISO-2). Omit/null = all registered countries. */
  country?: string | null
  /** Max parallel region fetches across all platforms. */
  regionConcurrency?: number
  /** Called after each region attempt (success or failure) completes, for
   *  callers that want to report live crawl progress (see enrich.ts). `last`
   *  identifies the region that was just attempted, so callers can break the
   *  done/total tally down per country. */
  onRegionDone?: (done: number, total: number, last: { country: string; region: string }) => void
  /** Called for each successful regional crawl before it is merged. */
  onRegionResult?: (country: string, region: string, result: CrawlResult) => void | Promise<void>
  /** Cooperative cancellation used by exclusive scheduled/manual jobs. */
  signal?: AbortSignal
}

/**
 * Crawl every registered region (optionally filtered to one country) and merge
 * into one result.
 *
 * Concurrency: regions run in parallel up to `regionConcurrency`. Inside a
 * crawler, the implementation does its own detail-fetch concurrency. Failures
 * in individual regions don't abort the whole run — they show up as zero
 * auctions for that region and are returned in `errors`.
 */
export async function crawlAll(
  opts: CrawlAllOptions = {},
): Promise<CrawlResult & { errors: { country: string; region: string; message: string }[] }> {
  await ensureEnabledCountriesLoaded()
  const concurrency = opts.regionConcurrency ?? 4
  const all = listRegions().filter(
    (r) => !opts.country || r.country === opts.country.toLowerCase(),
  )
  const results: CrawlResult[] = []
  const errors: { country: string; region: string; message: string }[] = []

  let cursor = 0
  let regionsDone = 0
  async function worker() {
    while (cursor < all.length) {
      opts.signal?.throwIfAborted()
      const idx = cursor++
      const r = all[idx]
      if (!r) continue
      const release = markCountryBusy(r.country)
      try {
        const result = await crawlSingle({
          country: r.country,
          region: r.code,
          immobilienOnly: opts.immobilienOnly,
          enrichDetails: opts.enrichDetails,
        })
        opts.signal?.throwIfAborted()
        await opts.onRegionResult?.(r.country, r.code, result)
        results.push(result)
      } catch (err) {
        if (opts.signal?.aborted) opts.signal.throwIfAborted()
        errors.push({
          country: r.country,
          region: r.code,
          message: (err as Error).message,
        })
      } finally {
        release()
      }
      opts.onRegionDone?.(++regionsDone, all.length, { country: r.country, region: r.code })
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))

  const merged = results.flatMap((r) => r.auctions)
  const totalReported = results.reduce<number | null>(
    (sum, r) => (r.totalReported == null ? sum : (sum ?? 0) + r.totalReported),
    null,
  )

  return {
    platform: MULTI_PLATFORM,
    // The union of what actually delivered across every region. Unlike
    // `countries`/`regions` below this is deliberately NOT the requested
    // scope: it feeds expiry, where claiming a failed platform succeeded
    // would hide its whole catalog (see server/utils/crawl-state.ts).
    platformsSucceeded: [...new Set(results.flatMap((r) => r.platformsSucceeded))],
    source: [...new Set(results.map((r) => r.source))].join(', '),
    // Reflect the requested scope, not just the successful subset — failed
    // regions still belong to the run and reappear in `errors`.
    countries: [...new Set(all.map((r) => r.country))],
    regions: [...new Set(all.map((r) => r.name))],
    fetchedAt: new Date().toISOString(),
    totalReported,
    auctions: merged,
    errors,
  }
}
