# Plan

## Ansatz

Ein stündlicher Task misst den Server und legt je Stunde eine Zeile ab. Die Seite liest nur diese Zeilen, die schnellen Werte aus `/proc` und `statfs` und vorhandene Protokolltabellen.

### Server

- `server/utils/host-metrics.ts` (neu): Arbeitsspeicher und Swap aus `/proc/meminfo`, Last aus `/proc/loadavg`, Kerne aus `os`, Platte aus `fs.statfs` auf dem Cache-Volume. Im Container sind das die Werte des Hosts.
- `server/utils/disk-usage.ts` (neu): Fotos als Summe der Objektgrößen in `storage.objects`, Datenbank aus `pg_database_size` und den größten Tabellen aus `pg_total_relation_size`, App-Cache durch Ablaufen von `.cache_zvg`. Sonstiges = belegt minus diese drei.
- Neue Tabelle `ops_samples` (Drizzle-Migration): Zeitpunkt, die Messwerte, Aufteilung als `jsonb`.
- `server/tasks/ops-sample.ts` (neu, stündlich und beim Start): misst, speichert, löscht Zeilen älter als 90 Tage.
- `lib/ops-thresholds.ts` (neu): Schwellen und Ampel, gemeinsam für Dashboard und Problemliste.
- Prognose: lineare Ausgleichsgerade über die Plattenbelegung der letzten 14 Tage; erst ab 7 Tagen Verlauf und nur bei Zuwachs.

### Verarbeitung

- `server/utils/dashboard-processing.ts` (neu), je Zeitraum (24 h, 7 d, 30 d):
  - abgerufene Details aus `auction_fetch_state.detail_fetched_at`,
  - KI-Aufrufe, Fehlschläge je Modell und Kosten aus `llm_usage_events`,
  - Fehler nach Task und Kategorie aus `task_run_errors`,
  - Rückstand je Land und Stufe aus `status_daily_snapshots` (letzter Stand, Differenz zum Beginn des Zeitraums, Restdauer = Rückstand ÷ Abbau je Tag, nur bei Abbau). Tagesstände gibt es nur einmal am Tag: Bei 24 h ist es der Vergleich mit gestern.

### Oberfläche

- `GET /api/settings/dashboard/server` (schnell, auch für die Problemliste) und `GET /api/settings/dashboard/processing?range=24h|7d|30d`.
- `pages/settings/dashboard.vue` (neu), in `lib/settings-nav.ts` unter „Betrieb“.
- `SettingsDashboardServer` und `SettingsDashboardProcessing` (neu).
- Überschrittene Schwellen kommen als `kind: 'resource'` in `lib/settings-problems.ts`.

Tests: Parser für `/proc`, Aufteilung und Ausfall einzelner Quellen, Schwellen, Prognose, Kennzahlen je Zeitraum, Endpunkt, Problemliste.

## UI Building Blocks

- **Reused as it is**: `ShadcnCard`, `ShadcnTable`, `ShadcnButton`, `SettingsStatusBar`, Tokens `success`, `warning`, `destructive`.
- **Extended**: `SettingsProblemList` um die neue Problemart, `SettingsNav` um den Eintrag.
- **New**: `SettingsMetricTile` (Kennzahl mit Ampel, fünfmal verwendet), die zwei Abschnitte und ein Liniendiagramm für die Plattenbelegung nach dem Muster von `SettingsDailyStatusChart`.

## Reuse

- **Reused as it is**: `useSettingsError`, `useChartColors`, `runExclusiveTask`, `getAppRuntimeStatus` (Neustarts).
- **Extended**: `collectProblems`.
- **New**: Messung, Tabelle und Kennzahlabfragen. Geprüft: `operations-status` liest nur den Bericht eines Host-Reporters, der hier nicht eingerichtet ist; `llm-costs` kennt weder Ablehnungen je Modell noch Zeiträume in Stunden.

## Constitution Check

Worktree und Branch `feat/ops-dashboard`, Änderung per Pull Request. Eine neue Tabelle über eine Migration, keine neuen Abhängigkeiten, Dateien höchstens 500 Zeilen.
