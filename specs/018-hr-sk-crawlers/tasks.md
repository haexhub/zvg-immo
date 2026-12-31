# Tasks: Versteigerungen aus Kroatien und der Slowakei

## Phase 1: Kroatien (eigener PR)

- [x] T001 `HOST_LIMITS` um `ponip.fina.hr` erweitern (`server/utils/host-limiter.ts`)
- [x] T002 Land `hr`: `server/utils/countries.ts`, `i18n/locales/{de,en}.json`, `lib/auction-time.ts`, `lib/country-bounds.ts`
- [x] T003 Test und CSV-Parser (`server/crawlers/hr/csv.ts`)
- [x] T004 Test und Liste (`server/crawlers/hr/list.ts`, `constants.ts`)
- [x] T005 Test und Detailseite (`server/crawlers/hr/detail.ts`)
- [x] T006 Test und Ergebnis (`server/crawlers/hr/result.ts`)
- [x] T007 `DETAIL_TITLE_PLATFORMS` um `hr-fina` erweitern (`server/utils/auction-merge.ts`)
- [x] T008 Crawler registrieren (`server/crawlers/hr/index.ts`, `server/crawlers/registry.ts`)
- [x] T009 Probelauf gegen das echte Portal, Lint, Typprüfung, Tests

## Phase 2: Slowakei (eigener PR, nach Phase 1)

- [x] T010 Offene Fragen aus `plan.md` an echten Beispielen klären
- [x] T011 `HOST_LIMITS` um `notar.sk` erweitern; Land `sk` wie T002
- [x] T012 OCR: `sk: ['slk']` in `pdf-ocr.ts`, `tesseract-ocr-data-slk` im `Dockerfile`
- [x] T013 entfällt: Titel ist neutral, die Objektart liefert die Extraktion
- [x] T014 Test und Crawler `server/crawlers/sk/` (Liste, Detail, Ergebnis), registrieren

## Phase 3: Slowakische Gerichtsvollzieher-Versteigerungen (eigener PR)

- [x] T015 Test und Crawler `server/crawlers/sk/exekutor/`, registrieren, `HOST_LIMITS`
