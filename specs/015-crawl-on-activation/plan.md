# Plan

## Ansatz

Nur Oberfläche, keine Änderung am Server. Die Ländertabelle ruft nach erfolgreichem Speichern den vorhandenen Länder-Crawl auf.

- `pages/settings/countries/index.vue`: beim Einschalten `forceStage('crawl')` für das Land; Schalter bleiben gesperrt, bis der Start angenommen ist; Erfolg und Fehler stehen über der Tabelle. Die Zahlen lädt `useCountryStatus` nach Laufende schon selbst neu.
- `composables/settings/useCountrySources.ts`: `setEnabled` meldet, ob gespeichert wurde.
- `pages/settings/countries/[country].vue`: im Schritt „Crawling“ eigene Beschriftung und Überschrift der Rückfrage.
- `i18n/locales/{de,en}.json`: `crawlNow`, `crawlTitle`, neuer Text in `forceConfirm.crawl`.

Test: `setEnabled` liefert `true` nur bei gespeicherter Änderung. Danach `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm check:design` und eine Sichtprüfung im Browser, soweit die App lokal startet.

## UI Building Blocks

- **Reused as it is**: `ShadcnSwitch`, `ShadcnButton`, `components/ConfirmDialog.vue`; Rückmeldung als Text nach DESIGN.md Abschnitt 6.
- **Extended**: keine.
- **New**: keine.

## Reuse

- **Reused as it is**: `useCountryStatusActions.forceStage` (`composables/settings/useCountryStatusActions.ts`), POST `server/api/settings/countries/[country]/enrich.post.ts`, `useCountryStatus`.
- **Extended**: `useCountrySources.setEnabled` (`composables/settings/useCountrySources.ts`) bekommt den Rückgabewert `boolean`; einziger Aufrufer ist `pages/settings/countries/index.vue`.
- **New**: keine.

## Constitution Check

Worktree und Topic-Branch, Änderung per Pull Request. Keine neuen Abhängigkeiten, alle Dateien unter 500 Zeilen.
