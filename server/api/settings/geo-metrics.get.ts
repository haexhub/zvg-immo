// Feeds SettingsGeoMetricsCard.vue: what build-geo-features.ts and
// build-auction-geo-metrics.ts have produced so far. Whether they are running is
// part of GET /api/settings/llm-batch-jobs, like every tracked task.

export interface GeoMetricsStatus {
  /** Approximate. */
  geoFeaturesRows: number
  latestEpoch: number | null
  latestEpochCompletedAt: string | null
  auctionGeoMetricsRows: number
}

export default defineEventHandler(async (event): Promise<GeoMetricsStatus> => {
  const db = getPool()
  if (!db) {
    return { geoFeaturesRows: 0, latestEpoch: null, latestEpochCompletedAt: null, auctionGeoMetricsRows: 0 }
  }

  const [{ rows: featureRows }, { rows: epochRows }, { rows: metricRows }] = await Promise.all([
    // The planner's estimate (refreshed by every rebuild's ANALYZE): counting
    // millions of rows can take longer than a request may.
    db.query<{ count: string }>("SELECT GREATEST(reltuples, 0)::bigint AS count FROM pg_class WHERE oid = 'geo_features'::regclass"),
    db.query<{ epoch: number; completed_at: string }>(
      'SELECT epoch, completed_at FROM geo_features_epochs ORDER BY epoch DESC LIMIT 1',
    ),
    db.query<{ count: string }>('SELECT count(*) FROM auction_geo_metrics'),
  ])

  return {
    geoFeaturesRows: Number(featureRows[0]?.count ?? 0),
    latestEpoch: epochRows[0]?.epoch ?? null,
    latestEpochCompletedAt: epochRows[0]?.completed_at ?? null,
    auctionGeoMetricsRows: Number(metricRows[0]?.count ?? 0),
  }
})
