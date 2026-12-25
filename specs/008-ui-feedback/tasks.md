# Tasks: Zustandsfarben, Löschbestätigung und Löschbuttons vereinheitlichen

Input: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [quickstart.md](quickstart.md)

## Phase 1: Foundational

- [X] T001 `success` und `warning` in `assets/css/tailwind.css` (`:root`, `.dark`, `@theme inline`)

## Phase 2: User Story 1 - Zustandsfarben (P1)

- [X] T002 [US1] Grüne Klassen auf `success`: `components/settings/*.vue`, `components/LawyerContact.vue`, `pages/{login,signup,forgot-password,reset-password}.vue`
- [X] T003 [US1] Band- und Urteilsklassen auf `success`/`warning`: `components/Auction/{DetailLocationSection,DetailOverviewSections,LeisureTourismProfiles}.vue`, `components/settings/{SettingsMessageDetails,SettingsOperationsCard}.vue`
- [X] T004 [US1] Popup-Fläche `bg-popover` in `components/Auction/Map.client.vue`; Farben in `components/LotPopover.vue` auf Tokens, Link als `Button as-child`

## Phase 3: User Story 2 - Bestätigungsdialog (P2)

- [X] T005 [US2] Test `composables/useConfirm.test.ts` (ja, nein, zweite Anfrage beantwortet die erste mit nein)
- [X] T006 [US2] `composables/useConfirm.ts`
- [X] T007 [US2] `components/ui/confirm-dialog/{ConfirmDialog.vue,index.ts}`, Texte `confirmDialog.*` in `i18n/locales/{de,en}.json`, einmal in `app.vue`, Abbruch bei Routenwechsel
- [X] T008 [US2] `window.confirm` ersetzen: `components/settings/{ArchiveBrowser,SettingsLawyersCard,SettingsLlmProfilesCard}.vue`, `pages/admin/auktion/[platform]/[id].vue` (Versionen vor der Rückfrage festhalten)

## Phase 4: User Story 3 - Löschbuttons (P3)

- [X] T009 [US3] `variant="destructive"`: `components/settings/{SettingsLawyersCard,SettingsLlmAssignmentsCard,SettingsLlmProfilesCard}.vue`, `pages/account.vue`

## Phase 5: Polish

- [X] T010 `DESIGN.md`: Logo-Ausnahme, Rückfrage nur bei Datenverlust, Pfad des Dialogs
- [X] T011 Prüfungen aus `quickstart.md`

## Dependencies

T001 vor T002–T004. T005 vor T006 vor T007 vor T008. T009 ist unabhängig. MVP ist US1.
