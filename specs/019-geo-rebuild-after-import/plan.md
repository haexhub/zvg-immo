# Plan

Stündlicher Task `geo-rebuild-check`. Er nutzt `osmImportedSince`
(`server/utils/geo-build-progress.ts`) und `startGeoRebuild`
(`server/utils/tasks/geo-rebuild.ts`). Der Zeitpunkt des letzten automatischen Starts
steht in `app_settings` (`geo_features_auto_rebuild_at`). Ohne Eintrag zählt jeder
Import als neu, der erste Lauf nach dem Ausrollen baut also einmal neu.

Verworfen: Anstoß durch den Host-Job (liegt in einem anderen Repository und bräuchte
Zugangsdaten für die Admin-API).
