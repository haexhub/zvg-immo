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
| `0,00 EUR` als höchstes Gebot | Beweist allein nichts: verschobene Runden zeigen es auch, oft ohne Vermerk unter „Napomena“. `GET /get/drazba/info?idsNdmt={ID}` nennt je Runde Status, Gebot und `noBids` (braucht die Cookies von `/pregled/nadmetanja-u-tijeku`). |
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
  `tesseract-ocr-data-slk`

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

**Ergebnis**: aus `/get/drazba/info` zur `ID nadmetanja`, nicht aus der Detailseite (sie gehört
zum Objekt und zeigt die jüngste Runde). Statuswerte wie im Seitenskript:

| `statusNdmt` | Ergebnis |
|---|---|
| 2, 10 (beendet) mit Gebot > 0 | `awarded` mit Betrag |
| 2, 10 mit `noBids` | `no_bid` |
| 6, 7, 8, 9 (unterbrochen, eingestellt, verschoben) | `cancelled` |
| alles andere | `pending` (nach den Wiederholungen `unknown`) |
| 0 oder keine JSON-Antwort | Fehler werfen |

## Phase 2: Slowakei (`sk-notar`)

```text
server/crawlers/sk/
├── constants.ts, list.ts, detail.ts, result.ts, index.ts
└── fixtures/, *.test.ts
```

**Liste**: Ankündigungen und wiederholte Versteigerungen ab heute, nur „Nehnuteľná vec“
(steht erst auf der Meldungsseite). Meldungsseiten werden im Speicher gemerkt. Absagen,
Scheitern und Ungültigkeit nennen unter „Súvisiace spisové značky“ ihre Ankündigung; diese
Auktion entfällt.

**Grenze des Portals**: nach rund zehn Seiten (alle Seitenarten) kommt eine Sperrseite mit
Status 200. Die genaue Regel ist unbekannt; 12 s Abstand allein reichen nicht. Die Sperrseite
gilt nie als Inhalt (der Host-Limiter macht daraus eine 429, auch für die Extraktion), der Crawler wartet (90 s, 90 s, 180 s) und fragt erneut. Der erste Crawl
nach einem Neustart dauert deshalb deutlich über zehn Minuten.

**Detail**: Die KI-Extraktion liefert keine Adresse. `enrichOne` liest deshalb das gescannte
PDF per OCR und entnimmt Gemeinde, Bezirk und „Najnižšie podanie“ (Startpreis). Beschreibung,
Fläche und Schätzwert liefert die Extraktion (`LIST_PRICE_ONLY_PLATFORMS`). Der Ort in der
Meldung ist der Versteigerungsraum und wird nie Objektadresse.

**Ergebnis**: Die Ankündigung verlinkt ihre Folgemeldungen; nur solche mit demselben
Versteigerungstag zählen.

| Folgemeldung | Ergebnis |
|---|---|
| upustenie, zmarenie, neplatnosť | `cancelled` |
| výsledok, PDF nennt einen Preis „Cena dosiahnutá vydražením“ | `awarded` |
| výsledok, PDF enthält allein in einer Zeile „Nebolo urobené ani najnižšie podanie“ | `no_bid` |
| sonst | `pending` (nach den Wiederholungen `unknown`) |

„Zmarenie“ heißt auch: der Meistbietende hat nicht gezahlt. Es ist deshalb nie `no_bid`.
Bei Tabellen-Layouts liest die OCR Ort oder Preis teils nicht; dann bleiben sie leer.

## Nach dem Ausrollen

Länder unter `/settings/countries` aktivieren. OSM-Import für `hr` und `sk` anfordern
(Host-Job).

## Risiken

- FINA und die Notarkammer können die nicht dokumentierten Endpunkte jederzeit ändern.
- Lizenz: Der FINA-Datensatz auf data.gov.hr ist vor dem Ausrollen zu bestätigen. Für das
  slowakische Register sind keine Nutzungsbedingungen geprüft.
