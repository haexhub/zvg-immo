# Spec: OSM-Importe aktuell halten

**Stand**: 2026-12-31

## User Story

Als Betreiber muss ich für OSM-Daten nichts anklicken und keine Länderliste auf dem
Server pflegen: neue Länder werden geladen, sobald ich sie einschalte, und alte Daten
werden von selbst erneuert.

## Anforderungen

- Die App veröffentlicht je Land den Geofabrik-Pfad, das Zeitbudget und den nötigen
  freien Plattenplatz (`app_settings.osm_import_catalog`, beim Start).
- Der Host-Job importiert die unter `/settings/countries` eingeschalteten Länder,
  zusätzlich die Schweiz (kein Crawler, deckt die deutsche Grenze ab).
- Länder ohne Daten und ausdrücklich angeforderte Länder kommen zuerst, alle im
  selben Lauf.
- Danach wird je Lauf höchstens ein Land erneuert, dessen Daten älter als 90 Tage
  sind: das am längsten nicht versuchte, damit ein dauerhaft scheiterndes Land die
  anderen nicht blockiert.
- Der Schutz bei zu wenig Plattenplatz bleibt.
- Solange die App Geo-Merkmale neu baut (`geo_features_unfinished_build`), wird nichts
  erneuert; fehlende und angeforderte Länder laden trotzdem.
- Nach einem Lauf, der etwas geladen hat, folgt `VACUUM`, damit das nächste Land den
  Platz der alten Zeilen nutzen kann.

## Entscheidungen

- Nicht „alle Länder mit Crawler“: USA und Kanada allein sind rund 19 GB Auszug und
  passen nicht auf die Platte. Eingeschaltet heißt geladen.
- Ausgeschaltete Länder behalten ihre Daten, werden aber nicht erneuert.
- Die Auswahl passiert im Job (SQL in der Ansible-Rolle `zvg-immo`), der Katalog in
  der App (`server/utils/osm-import-catalog.ts`).
- Erst die App ausrollen, dann den Job: ohne Katalog bricht der Job mit Meldung ab.
