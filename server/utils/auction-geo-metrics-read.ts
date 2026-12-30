// Small dedicated reader for the auction_geo_metrics row consumed by GIS
// WP-8 (leisure-tourism-profile.ts). Deliberately not folded into
// auction-record.ts: that reader is used broadly (admin lists, batch reads)
// where this extra join would be dead weight on every row; only the
// detail-page route (server/api/auction/[platform]/[id].get.ts) needs it,
// same reasoning as location-enrichment.ts's own dedicated per-auction read.
import { getPool } from './db'
import type { LeisureTourismMetricsInput } from './leisure-tourism-profile'

interface GeoMetricsRow {
  dist_ski_m: number | null
  dist_sea_m: number | null
  dist_swimming_m: number | null
  dist_hiking_m: number | null
  tourism_density_count: number | null
  attraction_density_count: number | null
  computed_at: Date | null
}

export async function readAuctionGeoMetrics(platform: string, externalId: string): Promise<LeisureTourismMetricsInput | null> {
  const db = getPool()
  if (!db) return null
  const { rows } = await db.query<GeoMetricsRow>(
    // A country without imported OSM data measures nothing, or only what
    // reaches across a neighbour's border: neither is a judgement about the
    // auction. Every country has lakes, so they mark an imported one.
    `SELECT m.dist_ski_m, m.dist_sea_m, m.dist_swimming_m, m.dist_hiking_m,
            m.tourism_density_count, m.attraction_density_count, m.computed_at
     FROM auction_geo_metrics m
     JOIN auctions a ON a.platform = m.platform AND a.external_id = m.external_id
     WHERE m.platform = $1 AND m.external_id = $2
       AND EXISTS (SELECT 1 FROM geo_features g WHERE g.kind = 'lake' AND g.country = a.country)`,
    [platform, externalId],
  )
  const row = rows[0]
  if (!row || row.computed_at == null) return null
  // Nothing at all nearby means the row predates its country's import.
  const measured = [row.dist_ski_m, row.dist_sea_m, row.dist_swimming_m, row.dist_hiking_m]
  if (measured.every((m) => m == null) && !row.tourism_density_count && !row.attraction_density_count) return null
  return {
    distSkiM: row.dist_ski_m,
    distSeaM: row.dist_sea_m,
    distSwimmingM: row.dist_swimming_m,
    distHikingM: row.dist_hiking_m,
    tourismDensityCount: row.tourism_density_count,
    attractionDensityCount: row.attraction_density_count,
  }
}
