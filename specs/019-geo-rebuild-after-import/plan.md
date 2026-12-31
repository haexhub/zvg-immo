# Plan

Stündlicher Task `geo-rebuild-check`, der `startGeoRebuild`
(`server/utils/tasks/geo-rebuild.ts`) anstößt. Jeder frische Build (Knopf oder Task)
vermerkt in `app_settings` (`geo_features_covered_import`) den neuesten Import, den er
beim Start sieht; die Zugriffe stehen in `server/utils/geo-build-progress.ts`. Gewartet
wird, solange eine Staging-Tabelle des Import-Jobs existiert. Ohne Eintrag zählt jeder
Import als neu, der erste Lauf nach dem Ausrollen baut also einmal neu.

Verworfen: Anstoß durch den Host-Job (liegt in einem anderen Repository und bräuchte
Zugangsdaten für die Admin-API).
