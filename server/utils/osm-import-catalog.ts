// Which OSM extracts exist for the app's countries. The host job
// (ansible role zvg-immo, osm-import/import.sh.j2) reads this from
// app_settings.osm_import_catalog and imports the entries whose country is
// switched on under /settings/countries (or marked `always`). A new country
// needs an entry here and nothing on the host.

export interface OsmImportCatalogEntry {
  iso2: string
  /** Region path on download.geofabrik.de, without `-latest.osm.pbf`. */
  geofabrikPath: string
  /** Budget for download, load and swap of this country alone. */
  timeoutSeconds: number
  /** Free disk space the host needs before it starts. A full disk stops
   *  Postgres. Estimates from the extract size, not measurements. */
  minFreeGb: number
  /** Imported although no crawler serves it. */
  always?: boolean
}

function entry(iso2: string, geofabrikPath: string, timeoutSeconds: number, minFreeGb: number): OsmImportCatalogEntry {
  return { iso2, geofabrikPath, timeoutSeconds, minFreeGb }
}

export const OSM_IMPORT_CATALOG: readonly OsmImportCatalogEntry[] = [
  entry('at', 'europe/austria', 14_400, 20),
  entry('ba', 'europe/bosnia-herzegovina', 3600, 8),
  entry('be', 'europe/belgium', 14_400, 16),
  entry('bg', 'europe/bulgaria', 3600, 8),
  entry('ca', 'north-america/canada', 57_600, 100),
  // Covers the German border.
  { ...entry('ch', 'europe/switzerland', 14_400, 15), always: true },
  entry('cz', 'europe/czech-republic', 14_400, 20),
  // Germany took over 8 h under load; both big ones get 14 h.
  entry('de', 'europe/germany', 50_400, 80),
  entry('dk', 'europe/denmark', 7200, 12),
  entry('ee', 'europe/estonia', 3600, 7),
  entry('es', 'europe/spain', 28_800, 30),
  entry('fi', 'europe/finland', 14_400, 18),
  entry('fr', 'europe/france', 50_400, 80),
  entry('gb', 'europe/united-kingdom', 28_800, 40),
  entry('gr', 'europe/greece', 7200, 10),
  entry('hr', 'europe/croatia', 7200, 10),
  entry('hu', 'europe/hungary', 7200, 10),
  entry('is', 'europe/iceland', 3600, 6),
  entry('it', 'europe/italy', 28_800, 35),
  entry('lt', 'europe/lithuania', 3600, 8),
  entry('lv', 'europe/latvia', 3600, 7),
  entry('pl', 'europe/poland', 28_800, 35),
  entry('pt', 'europe/portugal', 7200, 10),
  entry('ro', 'europe/romania', 7200, 10),
  entry('se', 'europe/sweden', 14_400, 20),
  entry('si', 'europe/slovenia', 7200, 10),
  entry('sk', 'europe/slovakia', 7200, 10),
  entry('us', 'north-america/us', 100_000, 200),
]
