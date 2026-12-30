# Plan

## Ansatz

Die App merkt sich im Speicher, welche Länder ein Crawl-Lauf noch bearbeitet. Die Ländertabelle fragt das alle 5 Sekunden ab.

- `server/utils/crawl-activity.ts` (neu): Lauf anmelden (eingereiht), starten, Land abhaken, abmelden; Lesen ergibt je Land `running` oder `queued`, `running` gewinnt.
- `server/tasks/enrich.ts`: `runEnrichTask` meldet den Lauf an, bevor er sich einreiht, und in `finally` ab. Umfang: das Land des Aufrufs, bei Einzelauktionen deren Länder, sonst alle aktiven.
- `server/tasks/refresh.ts`: bestimmt zuerst die fälligen Regionen, meldet deren Länder an und hakt je Region ab.
- `server/api/settings/crawl-activity.get.ts` (neu): liefert den Stand; Anmeldung wie bei allen `/api/settings/*`.
- `composables/settings/useCrawlActivity.ts` (neu): Abfrage beim Öffnen und danach alle 5 Sekunden; läuft kein Crawl mehr, werden die Zahlen neu geladen (nicht je Land: die Abfragen sind teuer).
- `components/settings/SettingsStatusSummary.vue`: optionale Angabe `activity` ersetzt den Text durch „Läuft“ (mit `Loader2`, Farbe `info`) oder „Eingereiht“.
- `pages/settings/countries/index.vue`: gibt `activity` in die Spalte „Crawling“ und fragt nach dem Einschalten sofort neu ab.
- `i18n/locales/{de,en}.json`: zwei Texte.

Tests: `crawl-activity` (Vorrang, Abhaken, Abmelden) und `runEnrichTask` (eingereiht, laufend, abgemeldet auch nach Fehler). Die bestehenden Tests für `refresh` müssen unverändert bestehen.

## UI Building Blocks

- **Reused as it is**: `SettingsStatusBar`, `Loader2`, Token `info`.
- **Extended**: `SettingsStatusSummary` (`components/settings/SettingsStatusSummary.vue`) bekommt `activity`.
- **New**: keine.

## Reuse

- **Reused as it is**: `usePollWhileActive` (`composables/settings/usePollWhileActive.ts`), `useCountryStatus.load`.
- **Extended**: `runEnrichTask` (`server/tasks/enrich.ts`) und `runRefresh` (`server/tasks/refresh.ts`) melden ihre Länder; Signaturen und Aufrufer bleiben.
- **New**: `server/utils/crawl-activity.ts` mit Endpunkt und `useCrawlActivity`. Geprüft: `progressByCountry` in `server/utils/task-runs.ts` kennt weder eingereihte Läufe noch den Listen-Abruf und wird nach Laufende nicht geleert; `isTaskActive` (`server/utils/exclusive-task.ts`) kennt keine Länder.

## Constitution Check

Eigener Worktree und Branch auf `015-crawl-on-activation`, Änderung per Pull Request. Keine neuen Abhängigkeiten, alle Dateien unter 500 Zeilen.
