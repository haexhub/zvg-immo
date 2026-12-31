# Plan

## Ansatz

Die Läufe melden je Auktion ihren Schritt an ein Register im Arbeitsspeicher. Die Tabelle fragt nur dieses Register alle 3 Sekunden ab. Die teuren Listenabfragen bleiben, wie sie sind.

- `server/utils/auction-activity.ts` (neu): je Lauf die eingeplanten Auktionen, die aktiven mit Stufe, Schritt, Zusatz (Modell, Zahl der Ablehnungen) und Beginn sowie die beendeten mit Ausgang. Endet der Lauf, bleiben nur seine Ausgänge noch zehn Minuten stehen.
- `server/api/settings/auction-activity.get.ts` (neu): `country`, `stage` (`crawl` oder `llm`) und die Schlüssel der sichtbaren Zeilen; liefert alle aktiven Auktionen des Landes (mit Titel und Plattform) und je angefragtem Schlüssel `waiting`, `done`, `failed` oder `unplanned`.
- Block „Gerade in Arbeit“ über der Liste: Er kommt aus diesem Register und ist damit unabhängig von Filter, Seite und Sortierung. Aktive Auktionen wechseln während eines Laufs zwischen „Offen“ und „In Arbeit“; eine Sortierung innerhalb der gefilterten Liste würde sie deshalb verlieren. Zeilen, die oben stehen, werden in der Liste darunter ausgeblendet.
- Reprocess: `reprocess-run.ts` meldet Kandidaten und Ausgang; `reprocess-single.ts` und `reprocess-input.ts` melden die Schritte über einen Callback `onStep`.
- Crawling: `enrich-worker.ts` meldet Kandidaten, Schritte und Ausgang.
- `reprocess-run.ts` und `enrich-worker.ts` stehen bei 500 Zeilen. Vorher werden die Provider-Wartelogik (`reprocess-provider-recovery.ts`) und das Dokumentarchivieren (`enrich-documents.ts`) ohne Verhaltensänderung ausgelagert.
- Spalte „Zeitpunkt“ in den Fehlerlisten: Die Statusendpunkte liefern zum letzten Fehler dessen gespeicherten Zeitpunkt mit (`lastErrorAt`); die Anzeige nutzt die vorhandene Datumsformatierung der Settings-Seite.

Tests: Register (mehrere Läufe, Verfall, `waiting` und `unplanned`), Reihenfolge der gemeldeten Schritte für Reprocess samt Fallback und für Enrich samt Fehlerfall, Endpunkt. Die bestehenden Tests müssen unverändert bestehen.

## UI Building Blocks

- **Reused as it is**: `ShadcnTable`, `ShadcnButton`, `Loader2`, Token `info`, `success`, `destructive`.
- **Extended**: `SettingsStatusTable` bekommt die Spalte „Fortschritt“ und den Block oben.
- **New**: `SettingsAuctionProgress` (Text einer Fortschrittszelle), weil Block und Liste dieselbe Zelle brauchen.

## Reuse

- **Reused as it is**: `usePollWhileActive`, abgefragt wie in `useCrawlActivity`, solange die Liste offen ist.
- **Extended**: die beiden Worker um Meldungen; `reprocessAuction` um die Option `onStep`.
- **New**: Register und Endpunkt. Geprüft: `crawl-activity.ts` kennt nur Länder, `progressByCountry` nur Zähler, die Claims in `auction-fetch-state` nur „in Arbeit“ ohne Schritt.

## Constitution Check

Worktree und Branch `fix/status-filter-highlight`, Änderung per Pull Request #689. Kein Schema, keine neuen Abhängigkeiten, alle Dateien höchstens 500 Zeilen.
