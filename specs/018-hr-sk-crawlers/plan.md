# Implementation Plan: Versteigerungen aus Kroatien und der Slowakei

**Branch**: `feat/hr-sk-crawlers` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

## Summary

Zwei neue Crawler nach dem `PlatformCrawler`-Vertrag, ein PR je Land. Kroatien verbindet
den CSV-Export mit zwei JSON-Listen über die Versteigerungs-ID. Die Slowakei liest das
notarielle Register und überlässt Objektdaten der vorhandenen PDF-Extraktion mit OCR.

## Ergebnisse der Vorabklärung (2026-12-30)

| Frage | Befund |
|---|---|
| 29 kroatische Immobilien ohne `uuid` | 8 endeten am selben Tag und stehen in der Liste der beendeten. Die übrigen 21 fehlen in FINAs eigenen Listen; Ursache unbelegt (vermutlich unterbrochen oder verschoben). Gezeigt wird nur, was in `najava` oder `tijek` steht. |
| `0,00 EUR` als höchstes Gebot | Von 242 jüngst beendeten gerichtlichen Versteigerungen hatte die Hälfte keinen Betrag. Das Handbuch definiert den Wert nicht. Es sagt aber: Unterbrechung und Verschiebung stehen unter „Napomena“. |
| Menge Slowakei | 47 Meldungen mit Termin ab 2027-01-01, alle Gegenstandsarten. Der Ertrag ist klein. |
| Slowakische Suche | Paginiert über `start=1,2,…`, rund 20 Zeilen je Seite. |
| Slowakisches PDF | Reiner Scan (Beispiel: 6 Seiten, 0 Zeichen Textlayer), sauber gedruckt. |
| Slowakische Ergebnisse | Eigene Meldung „Oznámenie o výsledku dražby“ mit PDF und Verweis auf das Aktenzeichen der Ankündigung. |
| Regeln und OCR | Kroatisch ist in `property-type.ts`, `sizes.ts` und `pdf-ocr.ts` vorhanden, Slowakisch nirgends. |

## Reuse

**Reused as it is**

- `createCrawlResult`, `PlatformCrawler` (`server/crawlers/types.ts`)
- `throwIfRateLimited` (`server/utils/source-rate-limit.ts`)
- `retryTransient` (`server/crawlers/transient-retry.ts`)
- `FetchedResult` und der Task `results` (`server/utils/tasks/results-run.ts`)
- `cheerio`, PDF-Laden und OCR (`server/utils/extract/pdf-documents.ts`, `pdf-ocr.ts`)
- Kroatische Muster in `lib/property-type.ts` und `server/utils/extract/sizes.ts`

**Extended**

- `platforms` (`server/crawlers/registry.ts`): beide Crawler
- `COUNTRY_NAMES` (`server/utils/countries.ts`), `countries.*` in `i18n/locales/{de,en}.json`
- Zeitzonen (`lib/auction-time.ts`), beide Ländertabellen (`lib/country-bounds.ts`)
- `HOST_LIMITS` (`server/utils/host-limiter.ts`): `ponip.fina.hr`, `notar.sk`
- `DETAIL_TITLE_PLATFORMS` (`server/utils/auction-merge.ts`): `hr-fina`, die Liste nennt keine Objektart
- Nur Slowakei: `COUNTRY_LANGUAGES` (`pdf-ocr.ts`) mit `sk: ['slk']`, `Dockerfile` mit
  `tesseract-ocr-data-slk`, slowakische Objektarten in `lib/property-type.ts`

**New**

- CSV-Parser mit Anführungszeichen und Zeilenumbrüchen in Feldern (`server/crawlers/hr/csv.ts`).
  Geprüft: `is/register.ts` trennt nur an `;` und `\n`, keine CSV-Bibliothek in `package.json`.
- Listen-, Detail- und Ergebnis-Parser je Portal unter `server/crawlers/{hr,sk}/`.

design: this feature has no user-facing UI, nothing to check.

## Technical Context

TypeScript (Nuxt/Nitro), PostgreSQL, Vitest. Keine neue Abhängigkeit, keine Migration.
Preise sind in beiden Ländern EUR.

## Constitution Check

- Worktree und PR je Land, kein Squash, Conventional Commits.
- Tests in eigenen Dateien; Module unter 500 Zeilen.
- Fixtures ohne Personennamen oder andere personenbezogene Angaben.
- Lokale Regel: keine Hinweise auf Agenten in Commits oder PR-Texten.
- `/speckit-*` ist in diesem Checkout nicht installiert; Skripte und Vorlagen werden von
  Hand befolgt.

## Phase 1: Kroatien (`hr-fina`)

```text
server/crawlers/hr/
├── constants.ts   # URLs, IDs, Region `all`
├── csv.ts         # CSV → Zeilen als Objekte
├── list.ts        # CSV + najava + tijek → Auction[]
├── detail.ts      # enrichOne
├── result.ts      # fetchResult
├── index.ts
└── fixtures/, *.test.ts
```

**Liste**: `externalId` = `ID nadmetanja`, `detailUrl` = `/predmet_prodaje/{uuid}`,
`marketValue` = „Utvrđena vrijednost“, `startingBid` = „Početna cijena“, Termin = Ende des
Bietzeitraums. Schlägt einer der drei Abrufe fehl, ist der Crawl unvollständig.

**Detail**: Gespanschaft, Ort und Straße ergeben `address`. Grundfläche ist die Summe der
Flurstücke, Wohnfläche die der Wohnungen; bei Miteigentum (`Suvlasništvo`) bleiben beide leer.

**Ergebnis**, in dieser Reihenfolge:

0. Die Seite gehört zum Objekt, nicht zur Runde: Nennt sie eine andere `ID nadmetanja`,
   → `pending` (nach den Wiederholungen `unknown`).
1. Ende noch nicht erreicht → `pending`.
2. „Napomena“ nennt Unterbrechung, Verschiebung oder Einstellung → `cancelled`.
3. Höchstes Gebot > 0 → `awarded` mit Betrag.
4. Höchstes Gebot `0,00` → `no_bid`.
5. Feld fehlt → Fehler werfen (keine Losseite).

Schritt 2 ist belegt: 4 von 115 geprüften gebotslosen Seiten vermerken „Postupak je
odgođen“ oder „prekinut“ und zeigen ebenfalls `0,00`.

## Phase 2: Slowakei (`sk-notar`)

```text
server/crawlers/sk/
├── constants.ts, list.ts, detail.ts, result.ts, index.ts
└── fixtures/, *.test.ts
```

**Liste**: Ankündigungen und wiederholte Versteigerungen mit künftigem Termin, nur
„Nehnuteľná vec“. **Detail**: Das angehängte PDF kommt in `documents`; Beschreibung, Objektort,
Wert und niedrigstes Gebot liefert die Extraktion. Der Ort in der Meldung ist der
Versteigerungsraum und wird nie als Objektadresse gesetzt.

Vor Phase 2 an echten Beispielen zu klären:

- Kommt die Objektadresse aus der Extraktion bis zur Geokodierung?
- Wie findet man zu einer Ankündigung die spätere Absage- oder Ergebnismeldung?
- Was steht in den Meldungen zu Scheitern („zmarenie“)? Ohne Beleg nie `no_bid`.

## Nach dem Ausrollen

Länder unter `/settings/countries` aktivieren. OSM-Import für `hr` und `sk` anfordern
(Host-Job).

## Risiken

- FINA und die Notarkammer können die nicht dokumentierten Endpunkte jederzeit ändern.
- Lizenz: Der FINA-Datensatz auf data.gov.hr ist vor dem Ausrollen zu bestätigen. Für das
  slowakische Register sind keine Nutzungsbedingungen geprüft.
