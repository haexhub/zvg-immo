# Spec: Geo-Merkmale nach einem OSM-Import neu bauen

**Stand**: 2026-12-31

## User Story

Als Betreiber muss ich nach einem OSM-Import nichts anklicken: Ski-, See-, Berg- und
die übrigen Entfernungen erscheinen für neu importierte Länder von selbst.

## Anforderungen

- Sind neue OSM-Daten importiert, startet derselbe Lauf wie der Knopf unter
  `/settings/location-data` (`geo_features`, danach `auction_geo_metrics`).
- Solange noch importiert wird (letzter Import jünger als zwei Stunden), wartet er.
- Je Import genau ein Versuch: ein fehlgeschlagener Lauf wiederholt sich nicht von selbst.
