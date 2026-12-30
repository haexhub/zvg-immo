// Shared WHERE-clause builder for the two public search endpoints:
// /api/auctions (paginated cards) and /api/auctions-geo (markers only). Both
// must agree exactly — a marker the list cannot show, or a card missing from
// the map, reads to the user as a broken filter — so the predicate lives here
// once instead of being copied per endpoint.

import type { Pool } from 'pg'
import { ensureEnabledCountriesLoaded, getEnabledCountryCodes } from '~/server/crawlers/registry'
import { getHideRulesOnlyAuctions } from '~/server/utils/app-settings'
import { loadRatesOrPegged } from '~/server/utils/exchange-rate'
import { CURRENT_AUCTION_CONDITIONS } from '~/server/utils/current-auction-sql'
import { GEO_METRIC_CATEGORIES } from '~/server/utils/geo-metric-categories'
import { proximityConditionAnyOf } from '~/server/utils/osm-proximity'
import { commaList, finiteNumber, hasExplicitHideRulesOnly, parseAuctionSearchFilters } from '~/lib/auction-search-filter-contract'

// A settlement counts as "urban" if a city/town-sized OSM place node sits
// within this radius; otherwise the auction is "rural". Arbitrary but easy
// to retune later — there's no existing urban/rural concept in this codebase
// to anchor to.
const URBAN_PLACE_TAGS = ['city', 'town']
const URBAN_RADIUS_METERS = 5_000

export interface AuctionSearchFilter {
  /** `WHERE …`, or '' when nothing is constrained. */
  predicate: string
  /** Positional parameters for `predicate`, starting at $1. */
  values: unknown[]
}

export { commaList, finiteNumber } from '~/lib/auction-search-filter-contract'

export async function buildAuctionSearchFilter(
  db: Pool,
  query: Record<string, unknown>,
): Promise<AuctionSearchFilter> {
  const filters = parseAuctionSearchFilters(query)
  const values: unknown[] = []
  const where: string[] = []
  const add = (value: unknown): string => {
    values.push(value)
    return `$${values.length}`
  }

  // A paused country keeps its raw data, history, watchlists and permalinks but
  // must stop surfacing in discovery (see server/crawlers/registry.ts). The
  // serving tables are never pruned on pause, so the enabled set has to be
  // applied here — unlike the list caches this replaced, which filtered on read.
  await ensureEnabledCountriesLoaded()
  const enabled = getEnabledCountryCodes()
  const requested = filters.countries
  const countries = requested.length ? requested.filter((entry) => enabled.includes(entry)) : enabled
  where.push(`a.country = ANY(${add(countries)}::text[])`)

  // Expiry (date passed, or a completed crawl no longer returned the listing).
  // `auctions` is never pruned, so this is applied at read time — see
  // current-auction-sql.ts for the rules and why every uncertainty keeps a row.
  where.push(...CURRENT_AUCTION_CONDITIONS)

  const regionNames = commaList(query.regionNames)
  if (regionNames.length) where.push(`(a.country || ':' || a.region) = ANY(${add(regionNames)}::text[])`)

  const search = filters.search.trim()
  if (search) {
    where.push(`concat_ws(' ', a.case_number, a.authority, a.title, d.address, d.description) ILIKE ${add(`%${search}%`)}`)
  }
  const authority = filters.authority
  if (authority && authority !== 'all') where.push(`a.authority = ${add(authority)}`)
  const category = filters.category
  if (category && category !== 'all') where.push(`d.property_type = ${add(category)}`)
  if (filters.platform.length) where.push(`a.platform = ANY(${add(filters.platform)}::text[])`)
  // Comma-list (not a single exact match) so the landing page's "best
  // maintained" rail can ask for multiple condition tiers at once
  // (neuwertig,gepflegt) — pages/search.vue's single-select UI still works
  // unchanged since commaList('x') === ['x'].
  const conditions = commaList(filters.condition).filter((entry) => entry !== 'all')
  if (conditions.length) where.push(`d.condition #>> '{}' = ANY(${add(conditions)}::text[])`)
  const features = filters.features
  if (features.length) where.push(`d.features && ${add(features)}::text[]`)
  if (filters.onlyWithPhotos) where.push('d.photo_count > 0')
  if (!filters.includeCancelled) where.push('a.cancelled = false')

  // pages/search.vue only puts llmOnly in the URL when the user overrode the
  // admin-configured default (/api/display-settings), so an absent parameter
  // means "use that default" — not "no filter".
  const hideRulesOnly = hasExplicitHideRulesOnly(query)
    ? filters.hideRulesOnly
    : await getHideRulesOnlyAuctions(db)
  if (hideRulesOnly) {
    // The jsonb columns keep AuctionExtraction's "never checked" (SQL NULL)
    // vs "checked, found nothing" (jsonb null) distinction, so IS NOT NULL
    // here means the same as the `? 'condition'` key-existence test it
    // replaces (see auction-details.ts's json()).
    where.push(`(
      d.extraction_source = 'llm'
      OR d.llm_analyzed_at IS NOT NULL
      OR d.condition IS NOT NULL
      OR d.features IS NOT NULL
      OR d.insights IS NOT NULL
    )`)
  }

  // Many sources publish only a starting bid, stored in the auction's own
  // currency: it stands in where there is no market value (see filterPriceEur
  // in lib/auction-filters.ts).
  let price = 'd.market_value_eur'
  if (finiteNumber(filters.priceMin) != null || finiteNumber(filters.priceMax) != null) {
    const rates = add(JSON.stringify({ ...await loadRatesOrPegged(), EUR: 1 }))
    price = `COALESCE(d.market_value_eur, NULLIF(d.starting_bid, 0) / (${rates}::jsonb ->> COALESCE(d.currency, 'EUR'))::numeric)`
  }

  const ranges: Array<[unknown, string, '>=' | '<=']> = [
    [filters.priceMin, price, '>='],
    [filters.priceMax, price, '<='],
    [filters.landMin, 'd.land_area_sqm', '>='],
    [filters.landMax, 'd.land_area_sqm', '<='],
    [filters.livMin, 'd.living_area_sqm', '>='],
    [filters.livMax, 'd.living_area_sqm', '<='],
    [filters.yearBuiltMin, 'd.year_built', '>='],
    [filters.yearBuiltMax, 'd.year_built', '<='],
    [filters.renovationYearMin, 'd.last_renovation_year', '>='],
    [filters.renovationYearMax, 'd.last_renovation_year', '<='],
  ]
  for (const [raw, column, operator] of ranges) {
    const value = finiteNumber(raw)
    if (value == null) continue
    // Postgres reads a bare parameter as the column's type. The year columns are
    // integers, so 2000.5 or 1e12 would fail the whole request; the cast avoids
    // that but bypasses the column's index, so only such values get it.
    const fitsInteger = Number.isInteger(value) && Math.abs(value) < 2 ** 31
    where.push(`${column} ${operator} ${add(value)}${fitsInteger ? '' : '::numeric'}`)
  }

  // Umgebung ("environment") proximity filters — GIS WP-5: a plain column
  // comparison against auction_geo_metrics (precomputed nightly from
  // geo_features, see server/tasks/build-auction-geo-metrics.ts) instead of a
  // live EXISTS/ST_DWithin join against osm_local_elements. Requires the
  // caller's FROM to LEFT JOIN auction_geo_metrics AS m — see
  // GEO_METRICS_JOIN_SQL (auctions.get.ts).
  for (const { param, column, cutoffMeters } of GEO_METRIC_CATEGORIES) {
    const candidate = filters[param as keyof typeof filters]
    const km = typeof candidate === 'number' ? candidate : null
    if (km == null || km <= 0) continue
    // Clamping, not rejecting: past the cutoff the precompute stores NULL, so
    // a larger radius would match strictly *fewer* rows than a smaller one
    // (see geo-metric-categories.ts). Everything within the cutoff is still a
    // correct answer to the wider request; dropping the filter entirely would
    // instead return auctions nowhere near the feature.
    const meters = Math.min(km * 1000, cutoffMeters)
    // A LEFT JOINed m with no row (ungeocoded auction) makes m.<column>
    // NULL, and NULL <= x is NULL — false in a WHERE clause, so an
    // ungeocoded auction correctly drops out only once a geofilter like this
    // one is actually active, same as the live query it replaces.
    where.push(`m.${column} <= ${add(meters)}`)
  }

  const urbanRural = filters.urbanRural
  if (urbanRural === 'urban' || urbanRural === 'rural') {
    const nearCity = proximityConditionAnyOf('place', URBAN_PLACE_TAGS, URBAN_RADIUS_METERS, add)
    // "No city nearby" says nothing without a position and the country's OSM data.
    const rural = `a.lat IS NOT NULL AND a.lng IS NOT NULL AND EXISTS (
      SELECT 1 FROM osm_local_elements c WHERE c.country = a.country
    ) AND NOT (${nearCity})`
    where.push(urbanRural === 'urban' ? nearCity : rural)
  }

  // Search-Grid: server-side viewport scoping — pages/search.vue sends the
  // map's current bounds once it has one, so the list can be paginated by
  // what's actually on screen instead of a relevance/date/price order that
  // has nothing to do with geography. A row with no lat/lng (not yet
  // geocoded) can never be known to be inside the viewport, and BETWEEN
  // against a NULL column is NULL — false in a WHERE clause — so it drops
  // out here the same way it would if it were simply missing from the map.
  const north = finiteNumber(query.north)
  const south = finiteNumber(query.south)
  const east = finiteNumber(query.east)
  const west = finiteNumber(query.west)
  if (north != null && south != null && east != null && west != null) {
    where.push(`a.lat BETWEEN ${add(south)} AND ${add(north)} AND a.lng BETWEEN ${add(west)} AND ${add(east)}`)
  }

  // "Immobilien in der Nähe" — the user's own browser-geolocated position,
  // filtered directly against the auction's own geocoded coordinates. No OSM
  // data involved, so it works everywhere an auction already has lat/lng.
  const nearLat = filters.nearLat
  const nearLng = filters.nearLng
  const nearRadiusKm = filters.nearRadius
  if (nearLat != null && nearLng != null && nearRadiusKm != null && nearRadiusKm > 0) {
    where.push(`a.lat IS NOT NULL AND a.lng IS NOT NULL AND ST_DWithin(
      ST_MakePoint(a.lng, a.lat)::geography,
      ST_MakePoint(${add(nearLng)}, ${add(nearLat)})::geography,
      ${add(nearRadiusKm * 1000)}
    )`)
  }

  return { predicate: where.length ? `WHERE ${where.join(' AND ')}` : '', values }
}
