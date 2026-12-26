# geo_features: ein partieller Index je Art

Stand: 2026-12-27. Status: Migration 0038, auf Prod vorab von Hand anzulegen.

## Problem

`build-auction-geo-metrics` sucht je Auktion das nächste Objekt von zehn Arten und zählt zwei weitere. Der einzige Geometrie-Index enthält alle Arten gemeinsam. Gibt es von einer seltenen Art nichts im Umkreis (keine Küste innerhalb von 200 km), liest Postgres dort erst alle Seen, Hotels und Wege. Auf Prod dauerten so 53 Auktionen 22 Minuten; ein Aufbau macht alle rund 59.700 Auktionen veraltet.

## Lösung

Ein partieller GiST-Index je gemessener Art (`MEASURED_GEO_FEATURE_KINDS` in `server/db/schema/geo.ts`). Zusammen sind sie so groß wie der gemeinsame Index.

Messung mit 2,0 Mio. künstlichen Punkten, lokal, warmer Cache, gleiche Ergebnisse:

| | je Auktion |
|---|---|
| gemeinsamer Index | 215–340 ms |
| ein Index je Art | 5–14 ms |

## Ausführung auf Prod

Vor dem Deployment, nicht während eines laufenden Aufbaus, in einer Session und ohne umschließende Transaktion:

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_sea ON geo_features USING gist (geom_3035) WHERE kind = 'sea';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_lake ON geo_features USING gist (geom_3035) WHERE kind = 'lake';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_river ON geo_features USING gist (geom_3035) WHERE kind = 'river';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_peak ON geo_features USING gist (geom_3035) WHERE kind = 'peak';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_airport ON geo_features USING gist (geom_3035) WHERE kind = 'airport';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_ski_area ON geo_features USING gist (geom_3035) WHERE kind = 'ski_area';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_ski_downhill ON geo_features USING gist (geom_3035) WHERE kind = 'ski_downhill';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_ski_nordic ON geo_features USING gist (geom_3035) WHERE kind = 'ski_nordic';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_hiking_route ON geo_features USING gist (geom_3035) WHERE kind = 'hiking_route';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_swimming ON geo_features USING gist (geom_3035) WHERE kind = 'swimming';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_tourism_supply ON geo_features USING gist (geom_3035) WHERE kind = 'tourism_supply';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_geo_features_geom_attraction ON geo_features USING gist (geom_3035) WHERE kind = 'attraction';
ANALYZE geo_features;
```

Danach prüfen; muss `12 | t` liefern:

```sql
SELECT count(*), bool_and(indisvalid)
FROM pg_index
WHERE indrelid = 'geo_features'::regclass
  AND indexrelid::regclass::text LIKE 'idx_geo_features_geom_%'
  AND indpred IS NOT NULL;
```

Einen ungültigen Index mit `DROP INDEX CONCURRENTLY <name>;` entfernen und neu anlegen.
