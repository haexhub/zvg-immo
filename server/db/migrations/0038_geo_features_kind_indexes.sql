-- Build these on production by hand with CREATE INDEX CONCURRENTLY before
-- deploying (docs/plans/2026-12-27-geo-features-kind-indexes.md); IF NOT EXISTS
-- then makes this a no-op. Requests wait for migrations, so building them here
-- over millions of rows would keep the site down meanwhile.
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_sea" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'sea';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_lake" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'lake';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_river" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'river';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_peak" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'peak';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_airport" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'airport';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_ski_area" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'ski_area';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_ski_downhill" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'ski_downhill';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_ski_nordic" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'ski_nordic';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_hiking_route" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'hiking_route';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_swimming" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'swimming';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_tourism_supply" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'tourism_supply';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_geo_features_geom_attraction" ON "geo_features" USING gist ("geom_3035") WHERE kind = 'attraction';
