# Tasks

## PR 1: Gerüst und Länder (Story 1, 2)

- [x] T001 `components/ui/switch`, `components/settings/SettingsStatusBar.vue`, Token `info` in `assets/css/tailwind.css`, Einträge in `DESIGN.md`
- [x] T002 `lib/settings-status.ts` mit Tests: Balkenanteile, dringendster Zustand, Summen, Adress-Parameter
- [x] T003 `composables/settings/useCountryStatus.ts` und `useCountryStatusActions.ts` aus `SettingsCountryStatusOverview.vue` herausziehen; Verlauf in `fetchCountryStatusOverview.ts` trennen
- [x] T004 [US1] `layouts/settings.vue` (Anmeldung, Laufanzeige) und `components/settings/SettingsNav.vue`
- [x] T005 [US1] Unterseiten unter `pages/settings/` mit den vorhandenen Karten; `pages/settings.vue` entfernen
- [x] T006 [US2] `pages/settings/countries/index.vue`: Tabelle, Filter, Aktiv-Schalter
- [x] T007 [US2] `pages/settings/countries/[country].vue`: Schritte, Zustände, Hauptaktion, Auktionstabelle, Verlauf
- [x] T008 Automatik und Not-Aus auf der Übersicht, Grenzen unter KI-Modelle; ersetzte Komponenten löschen
- [x] T009 Texte Deutsch und Englisch; `CLAUDE.md` anpassen
- [x] T010 Tests, Lint, Typecheck, Build, Sichtprüfung, Abgleich der Funktionen

## PR 2: Übersicht und Läufe (Story 3, 4)

- [x] T011 [US3] Problemliste in `lib/settings-problems.ts` mit Tests, Anzeige auf `/settings`
- [x] T012 [US4] Tabelle aller Läufe auf `/settings/runs`
- [x] T013 Prüfung wie T010

## PR 3: KI, Datenquellen, Gründe (Story 5, 6)

- [ ] T014 [US5] Zugänge, Anwälte und Datenquellen als Liste mit Seitenpanel
- [ ] T015 [US6] Endpunkt für häufigste Gründe mit Tests, Anzeige auf der Übersicht
- [ ] T016 Prüfung wie T010

T001 bis T003 vor allem anderen; T004 vor T005 bis T008.
