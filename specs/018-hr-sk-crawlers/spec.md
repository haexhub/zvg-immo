# Spec: Versteigerungen aus Kroatien und der Slowakei

**Stand**: 2026-12-30, Entwurf

## User Stories

1. **(P1) Kroatien** (`hr-fina`): Als Suchende sehe ich angekündigte und laufende
   Immobilienversteigerungen aus dem Register der FINA mit Lage, Fläche und Preis und
   nach dem Ende das Ergebnis.
2. **(P2) Slowakei** (`sk-notar`): Als Suchende sehe ich die Immobilienversteigerungen aus
   dem notariellen Zentralregister (NCRdr) mit Termin, Lage und Preis und nach dem Ende das
   Ergebnis, soweit veröffentlicht.

Kroatien wird zuerst gebaut und ist allein auslieferbar.

## Quellen (geprüft am 2026-12-30)

### Kroatien, `https://ponip.fina.hr/ocevidnik-web`

| Abruf | Inhalt |
|---|---|
| `GET /preuzmi/csv` | alle Verkaufsgegenstände, `;`-getrennt, ~10 MB, inklusive Historie: Gericht, Aktenzeichen, Beschreibung, Art, Schätzwert, Mindest- und Startpreis, Schrittweite, Kaution, Termine, `ID nadmetanja`. Kein Ort, kein Link |
| `GET /pregled/najava`, `GET /pregled/tijek` | JSON: angekündigte und laufende Versteigerungen mit `idNdmt` (= `ID nadmetanja`) und `uuid` |
| `GET /predmet_prodaje/{uuid}` | Gespanschaft, Gemeinde, Ort, Adresse, Flächen je Objektart, höchstes Gebot |
| `POST /pregled/zavrsena` | JSON, paginiert, neueste zuerst: beendete Versteigerungen mit `uuid` und `postignutaCijena` |

data.gov.hr führt einen FINA-Datensatz unter „Otvorena dozvola“. Ob er dieses Register meint,
ist vor dem Ausrollen zu bestätigen.

### Slowakei, `https://www.notar.sk/drazby/`

- Die Suche (GET, `auctionDateFrom`, `auction-search`) liefert eine Tabelle mit
  Aktenzeichen, Versteigerer, Antragsteller, Meldungstyp und Termin.
- `drazba?actId=…` liefert die Meldung mit Ort der Versteigerung, Gegenstandsart und dem
  angehängten PDF. Objekt und Preis stehen nur im PDF (dem Dateinamen nach ein Scan).
- Meldungstypen: Ankündigung, Änderung, wiederholte Versteigerung, Absage, Scheitern,
  Ungültigkeit, Ergebnis.

## Acceptance Scenarios

### Kroatien

1. **Given** eine angekündigte oder laufende Versteigerung mit Art `nekretnina`, **When** der
   Crawl läuft, **Then** erscheint sie mit Schätzwert als Marktwert, Startpreis als
   Startgebot (beide EUR), Termin und Link zur Detailseite.
2. **Given** ein Verkaufsgegenstand anderer Art (Fahrzeug, Recht), **Then** erscheint er nicht.
3. **Given** eine neue Auktion, **When** Enrich läuft, **Then** hat sie Ort, Adresse, Fläche
   und Objektart aus der Detailseite.
4. **Given** eine beendete Versteigerung mit höchstem Gebot über 0, **Then** zeigt sie
   `awarded` mit diesem Betrag, nie `sold` (das Gericht entscheidet erst danach).
5. **Given** eine beendete Versteigerung, für die die Seite `0,00 EUR` als höchstes Gebot
   nennt und keine Unterbrechung vermerkt, **Then** zeigt sie `no_bid`.
6. **Given** CSV oder eine der JSON-Listen ist nicht lesbar, **Then** gilt der Crawl als
   unvollständig und blendet keine Auktion aus.

### Slowakei

1. **Given** eine Ankündigung mit Gegenstandsart „Nehnuteľná vec“ und künftigem Termin,
   **Then** erscheint sie mit Termin und Link zur Meldung.
2. **Given** eine solche Auktion, **When** Enrich und Extraktion laufen, **Then** kommen
   Beschreibung, Lage, Fläche, Wert und niedrigstes Gebot aus dem PDF (OCR, slowakisches
   Sprachpaket).
3. **Given** eine Absage, ein Scheitern oder eine Ungültigkeit, **Then** verschwindet die
   Auktion aus der Suche und ihr Ergebnis ist `cancelled`.
4. **Given** eine veröffentlichte Ergebnismeldung, **Then** zeigt die Auktion das dort belegte
   Ergebnis, sonst `unknown`.

## Requirements

- Beide Plattformen erfüllen den `PlatformCrawler`-Vertrag einschließlich `fetchResult`
  (`server/crawlers/result-coverage.test.ts`).
- Beide Domains stehen in `HOST_LIMITS`.
- `hr` und `sk` erscheinen in `COUNTRY_NAMES` und sind nach dem Ausrollen nicht automatisch
  aktiviert.
- Kroatien nutzt eine Region `all`; die Gespanschaft steht erst auf der Detailseite.
- Produktionsmodule bleiben unter 500 Zeilen; Parser haben Tests gegen gekürzte Fixtures
  ohne Personennamen.

## Out of Scope

- Slowakische Gerichtsvollzieher-Versteigerungen: das Amtsblatt (Obchodný vestník) sperrt
  seine Detailseiten per robots.txt.
- Anhänge aus FINAs „Javna objava“.
- Andere Verkaufsgegenstände als Immobilien.

## Vor dem Plan zu klären

- 29 von 583 laufenden kroatischen Immobilien fanden in den JSON-Listen keinen `uuid`.
  Ursache bestimmen.
- Bedeutet `0,00 EUR` laut FINA-Handbuch sicher „kein Gebot“? Wie werden unterbrochene oder
  verschobene Versteigerungen vermerkt?
- Paginierung der slowakischen Suche und Menge der Immobilien darin.
- Aufbau der slowakischen Ergebnismeldung und der PDFs (OCR-Qualität, LLM-Kosten).
- Erkennen Regel-Extraktion und Geocoding Kroatisch und Slowakisch ausreichend?
