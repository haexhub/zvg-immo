# Implementation Plan: Settings-Seite neu aufbauen

**Branch**: `011-settings-navigation` · **Spec**: [spec.md](spec.md)

## Summary

Die Einzelseite wird in Unterseiten unter `pages/settings/` zerlegt. Ein neues Layout trägt Anmeldung, Navigation und Laufanzeige. Die vorhandenen Karten ziehen um; neu gebaut werden Übersicht, Ländertabelle, Länderseite und Läufe. Server-Änderung nur für User Story 6.

## Technical Context

Vue 3 / Nuxt 4, Tailwind 4, reka-ui, vue-i18n ohne Adress-Präfix. Vitest ohne Komponententests, daher Logik in reine Funktionen unter `lib/`. Höchstens 500 Zeilen je Datei. Keine neue Abhängigkeit.

## Reuse

- **Reused as it is**: `useSettingsAction`, `useSettingsError`, `usePollWhileActive`, `useSettingsTaskOverview`, `useLlmProfileOptions` (`composables/settings/`), `askConfirmation` (`composables/useConfirm.ts`), alle Endpunkte unter `/api/settings/*`; die Karten LlmCost, LlmBatch, Reprocess, OutboundDeliveries, Operations, Display, `ArchiveBrowser`, `SettingsClaudeFlow`, `SettingsAbacusFlow`.
- **Extended**:
  - `fetchCountryStatusOverview` (`composables/settings/fetchCountryStatusOverview.ts`): Verlauf getrennt abrufbar; einziger Aufrufer ist die bisherige Länderübersicht.
  - `SettingsDailyStatusSnapshot.vue`: Schritt und Sprache als Eigenschaft statt eigener Auswahl.
  - `SettingsLlmProfilesCard.vue`, `SettingsLawyersCard.vue`, `SettingsExternalDataCard.vue`: Liste plus Seitenpanel.
  - `readCrawlStatusByCountry`-Abfragen (`server/utils/crawl-status.ts`): häufigste Fehlermeldung je Land.
- **New**:
  - `composables/settings/useCountryStatus.ts`: geteilter Länderstand, aus `SettingsCountryStatusOverview.vue` herausgezogen.
  - `composables/settings/useCountryStatusActions.ts`: Sammel-, Einzel- und Komplettläufe, ebenfalls herausgezogen.
  - `lib/settings-status.ts`: Balkenanteile, dringendster Zustand, Adress-Parameter lesen. Kein Kandidat vorhanden; die Logik steckt heute in der Komponente.
  - `composables/settings/useCountrySources.ts` und `useAutomationSettings.ts`: aus den ersetzten Karten herausgezogen, weil je zwei Seiten sie brauchen.
  - `lib/settings-problems.ts` (Problemliste), `lib/settings-runs.ts` (Liste der Hintergrundläufe), `lib/operations-health.ts` (Host-Prüfung, aus `SettingsOperationsCard.vue` herausgezogen).
  - `composables/settings/useLlmStop.ts`: Not-Aus, geteilt zwischen Schalter und Problemliste.
  - `components/settings/`: `SettingsProblemList`, `SettingsRunsCard`.
  - `lib/settings-nav.ts`: Bereiche und aktiver Eintrag der Navigation.
  - `components/settings/`: `SettingsStatusSummary`, `SettingsStatusTable`, `SettingsRunIndicator`, `SettingsAutomationCard`, `SettingsLlmBudgetCard`.
  - `server/api/settings/status-error-reasons.get.ts` mit `server/utils/status-error-reasons.ts`: KI-Gründe aus `llm_usage_events`, Crawling-Gründe über `crawl-status.ts`. Kein Kandidat; `lastErrorMessages` im Länder-Endpunkt gilt nur für eine Tabellenseite.
  - `components/settings/SettingsEditPanel.vue` mit `composables/settings/useEditForm.ts`: Seitenpanel mit Rückfrage bei ungespeicherten Eingaben, genutzt von den Panels für Zugang, Anwalt und Datenquelle.
  - `lib/llm-profile-form.ts` und `lib/external-data-sources.ts`: Logik der Zugänge und Datenquellen, aus den Karten herausgezogen.

## UI Building Blocks

- **Reused as it is**: Button, Badge, Card, Checkbox, Input, Label, Select, Sheet, Table, Tabs, Accordion, Bestätigungsdialog.
- **Extended**: Bestätigungsdialog (`useConfirm.ts`, `ConfirmDialog.vue`): Titel und Knopftext wählbar, für Läufe, die Geld kosten statt Daten zu löschen.
- **New** (alle mit Eintrag in `DESIGN.md`):
  - `components/ui/switch` (Ein/Aus mit Sofortwirkung; Checkbox bleibt für Formulare und Listen). Gibt es auch in haex-ui.
  - `components/settings/SettingsStatusBar.vue`: gestapelter Balken; `Progress` kennt nur einen Wert.
  - `components/settings/SettingsEditPanel.vue`: Seitenpanel auf Basis von `Sheet` mit Formular, Fehlerzeile und Fußleiste.
  - Layout `layouts/settings.vue` mit `components/settings/SettingsNav.vue`: `DESIGN.md` verbietet Seiten eine eigene äußere Struktur, darum ein Layout. Mit dem Entwurf freigegeben.
  - Token `info` für „In Arbeit“, hell und dunkel; ersetzt die festen Farben in `STATUS_COLORS`.

## Seiten

| Adresse | Inhalt |
| ------- | ------ |
| `/settings` | Probleme, Automatik und Not-Aus, Gesamtstand |
| `/settings/countries` | Ländertabelle mit Aktiv-Schalter |
| `/settings/countries/[country]?stage=&lang=&status=` | Schritte, Auktionen, Verlauf |
| `/settings/runs` | Läufe, Testlauf, Batch-Aufträge |
| `/settings/ai?view=` | Verwendung, Zugänge, Grenzen |
| `/settings/ai-costs` | Kosten |
| `/settings/location-data` | Externe Quellen, Umgebungsfilter |
| `/settings/search` | Standardanzeige der Suche |
| `/settings/lawyers`, `/messages`, `/archive`, `/system` | vorhandene Karten |

## Entscheidungen

- **Anmeldung im Layout**: Ohne Sitzung rendert das Layout das Formular statt der Seite. So bleibt die aufgerufene Adresse erhalten, und keine Karte lädt vor der Anmeldung. Der Schutz selbst bleibt auf dem Server.
- **Länderstand geteilt**: Übersicht und Länder nutzen denselben Stand. Er lädt beim ersten Bedarf, auf Knopfdruck und nach Aktionen, nicht im Takt, weil der KI-Stand alle Auktionen durchläuft.
- **Teilausfall**: Jede Quelle der Übersicht lädt für sich und meldet ihren Fehler einzeln.
- **Zugänge speichern**: Der Endpunkt nimmt nur die ganze Liste. Das Panel bearbeitet genau einen Zugang und sendet die übrigen unverändert ohne API-Key; ein fehlender Key bedeutet auf dem Server „behalten“, solange Anbieter und Host gleich bleiben. Unveränderte Zugänge ohne nötigen Key blockieren das Speichern der anderen nicht.
- **Automatik speichern**: Schalter und Grenzen teilen einen Endpunkt, liegen aber auf zwei Seiten. Vor dem Schreiben wird frisch gelesen, damit keine Seite den Wert der anderen zurücksetzt.
- **Häufigster Grund**: Meldungen werden vor dem Zählen gekürzt und von Zahlen und Adressen bereinigt, sonst ist jede einzigartig.
- **Alte Seite**: `pages/settings.vue` und `SettingsCountryStatusOverview.vue`, `SettingsStatusPie.client.vue`, `SettingsTranslationLanguageStatusCard.vue`, `SettingsCountrySourcesCard.vue`, `CountryActionRow.vue`, `SettingsAutomationControlsCard.vue`, `SettingsLlmKillSwitchCard.vue` entfallen, sobald ihr Inhalt umgezogen ist.

## Lieferung in drei PRs

1. **Gerüst und Länder** (Story 1, 2): Layout, Navigation, alle Adressen mit den vorhandenen Karten, Ländertabelle und Länderseite. `/settings` zeigt vorerst Automatik, Not-Aus und Gesamtstand.
2. **Übersicht und Läufe** (Story 3, 4).
3. **KI, Datenquellen, Gründe** (Story 5, 6).

Nach jedem PR ist die Seite vollständig nutzbar.

## Prüfung

Vitest für `lib/settings-status.ts` und den neuen Endpunkt; Lint, Typecheck, Build. Sichtprüfung aller Seiten hell und dunkel, bei 360 px und breit, gegen eine Mock-API. Je PR Abgleich mit der Kartenliste in `CLAUDE.md`.

## Constitution Check

Worktree im Repository und PRs. Neue Artefakte sind oben gegen vorhandene geprüft. `DESIGN.md` und `CLAUDE.md` ändern sich mit, daher merged ein Mensch. Keine Verstöße.
