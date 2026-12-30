// Returns the structured current aggregate. An unknown id is only looked up
// upstream where the portal can be asked for that single listing (`findOne`);
// everywhere else it is a 404 until the next list refresh stores the auction.

import type { Auction, LocationEnrichment } from '~/types/auction'
import type { AuctionResult } from '~/types/auction-result'
import { geocodeAddress } from '../../../utils/geocode'
import { isSafePathSegment } from '../../../utils/path-segment'
import { publicError } from '../../../utils/public-error'
import { cacheKey } from '../../../utils/verkehrswert-cache'
import { applyDescriptionMarketValue } from '../../../utils/description-market-value'
import { deriveMarketValueEur, getRates } from '../../../utils/exchange-rate'
import { ensureEnabledCountriesLoaded, isCountryEnabled, platforms } from '../../../crawlers/registry'
import { readLatestObservedAuction } from '../../../utils/history'
import { readLocationEnrichment } from '../../../utils/external-data/location-enrichment'
import { readAuctionRecord } from '../../../utils/auction-record'
import { readAuctionResult } from '../../../utils/auction-result-read'
import { readAuctionRelationships, type RelatedAuction } from '../../../utils/auction-relationships'
import { readAuctionGeoMetrics } from '../../../utils/auction-geo-metrics-read'
import { buildLeisureTourismProfiles, type LeisureTourismProfiles } from '../../../utils/leisure-tourism-profile'
import { redactAuctionForPublication } from '../../../utils/public-auction-redaction'
import {
  checkInMemoryRateLimit,
  createInMemoryRateLimitState,
  recordInMemoryRateLimitHit,
} from '../../../utils/in-memory-rate-limit'
import { requestClientIp } from '../../../utils/request-client-ip'

// A live lookup costs upstream requests and this route is anonymous: without
// these bounds a caller enumerating random ids turns it into an amplifier
// against the source portals and grows the miss cache forever.
// ponytail: process-local limits, reset on restart and per container; a shared
// limiter (DB/Redis) is the upgrade path once the app runs on several replicas.
const LIVE_MISS_TTL_MS = 60_000
const MAX_LIVE_MISS_KEYS = 10_000
const LIVE_LOOKUP_RATE_LIMIT = { max: 10, windowMs: 10 * 60_000, maxKeys: 10_000 }
const liveMissCache = new Map<string, number>()
const liveLookupRateLimit = createInMemoryRateLimitState()

export interface AuctionDetail extends Auction {
  lat: number | null
  lng: number | null
  locationEnrichment: LocationEnrichment | null
  relatedAuctions: RelatedAuction[]
  leisureTourism: LeisureTourismProfiles
  sourcePlatform: { name: string; url: string } | null
  /** Set once the auction has ended and its outcome was read from the source. */
  result: AuctionResult | null
}

function cloneAuction(a: Auction): Auction {
  return {
    ...a,
    attachments: [...a.attachments],
    photoUrls: a.photoUrls ? [...a.photoUrls] : undefined,
    extraction: a.extraction ? { ...a.extraction, features: a.extraction.features ? [...a.extraction.features] : undefined } : undefined,
  }
}

async function findObservedAuction(platform: string, id: string): Promise<Auction | null> {
  const hit = await readLatestObservedAuction(platform, id)
  return hit ? cloneAuction(hit) : null
}

function hasFreshLiveMiss(key: string, now = Date.now()): boolean {
  const expiresAt = liveMissCache.get(key)
  if (expiresAt == null) return false
  if (expiresAt > now) return true
  liveMissCache.delete(key)
  return false
}

function rememberLiveMiss(key: string, now = Date.now()): void {
  // All entries share one TTL, so Map insertion order evicts the entry that
  // expires soonest.
  liveMissCache.delete(key)
  liveMissCache.set(key, now + LIVE_MISS_TTL_MS)
  if (liveMissCache.size > MAX_LIVE_MISS_KEYS) liveMissCache.delete(liveMissCache.keys().next().value!)
}

async function findLiveAuction(platform: string, id: string, requester: string): Promise<Auction | null> {
  const missKey = cacheKey(platform, id)
  if (hasFreshLiveMiss(missKey)) return null
  await ensureEnabledCountriesLoaded()
  const crawler = platforms.find((p) => p.id === platform)
  if (!crawler?.findOne || !isCountryEnabled(crawler.country)) return null
  const now = Date.now()
  if (!checkInMemoryRateLimit(liveLookupRateLimit, requester, now, LIVE_LOOKUP_RATE_LIMIT)) {
    throw createError({ statusCode: 429, statusMessage: 'live lookup rate limit exceeded' })
  }
  recordInMemoryRateLimitHit(liveLookupRateLimit, requester, now, LIVE_LOOKUP_RATE_LIMIT)
  let hit: Auction | null
  try {
    hit = await crawler.findOne(id)
  } catch (err) {
    // An unreachable portal says nothing about whether the auction exists.
    throw publicError('GET /api/auction', 503, 'Quellportal nicht erreichbar.', err)
  }
  if (!hit) {
    rememberLiveMiss(missKey)
    return null
  }
  const auction = cloneAuction(hit)
  deriveMarketValueEur(auction, await getRates())
  return auction
}

export default defineEventHandler(async (event): Promise<AuctionDetail> => {
  const platform = String(event.context.params?.platform ?? '')
  const id = String(event.context.params?.id ?? '')
  if (!isSafePathSegment(platform) || !isSafePathSegment(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid platform/id' })
  }
  const stored = await readAuctionRecord(platform, id)
  let observed: Auction | null = null
  if (!stored) {
    try {
      observed = await findObservedAuction(platform, id)
    } catch (err) {
      // A failed observation lookup is a database problem, not a miss — must
      // not fall through to findLiveAuction, or a database hiccup would
      // trigger a live upstream crawl on every affected detail page.
      throw publicError('GET /api/auction', 503, 'Beobachtungsverlauf nicht erreichbar.', err)
    }
  }
  const hit = stored?.auction ?? observed ?? (await findLiveAuction(platform, id, requestClientIp(event)))
  if (!hit) {
    throw createError({ statusCode: 404, statusMessage: 'auction not found' })
  }
  const auction = cloneAuction(hit)
  const platformInfo = platforms.find((p) => p.id === auction.platform)
  const sourcePlatform = platformInfo ? { name: platformInfo.name, url: platformInfo.baseUrl } : null
  // Cache-only lookup: the geocode task fills coordinates ahead of time, so
  // serving a detail page never blocks on Nominatim.
  const point = await geocodeAddress(auction.address, auction.country, { fetchMissing: false })
  // Source-provided coordinates (crawler-set, preserved in auction_details) beat
  // the geocoder guess — but only as a complete pair, never mixed with the
  // geocoder's.
  const sourcePoint =
    auction.lat != null && auction.lng != null ? { lat: auction.lat, lng: auction.lng } : null
  const lat = sourcePoint?.lat ?? point?.lat ?? null
  const lng = sourcePoint?.lng ?? point?.lng ?? null
  applyDescriptionMarketValue(auction)
  const [locationEnrichment, relatedAuctions, geoMetrics, result] = await Promise.all([
    readLocationEnrichment(platform, id).catch((err) => {
      console.warn(`[api/auction] location enrichment read ${platform}/${id}: ${(err as Error).message}`)
      return null
    }),
    readAuctionRelationships(platform, id),
    readAuctionGeoMetrics(platform, id).catch((err) => {
      console.warn(`[api/auction] geo metrics read ${platform}/${id}: ${(err as Error).message}`)
      return null
    }),
    readAuctionResult(platform, id).catch((err) => {
      console.warn(`[api/auction] result read ${platform}/${id}: ${(err as Error).message}`)
      return null
    }),
  ])
  const leisureTourism = buildLeisureTourismProfiles(geoMetrics)
  const publication = redactAuctionForPublication(auction)
  return { ...publication.auction, lat, lng, locationEnrichment, relatedAuctions, leisureTourism, sourcePlatform, result }
})
