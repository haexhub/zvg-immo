# Auktionsergebnisse: Quellenlage der übrigen 31 Plattformen

Stand 31.12.2026, nur öffentliche Seiten, keine Konten angelegt. Stichproben: „keine“ heißt
nicht gefunden. Vor jedem Parser an echten Seiten nachprüfen.

**Für das Lesen von Ergebnissen ist nirgends ein Konto nötig.** Bezahlkonten, die mehr
freischalten würden: Ontario (Ergebnisse der Nur-Mitglieder-Inserate) und, als Zweitquelle für Frankreich, vench.fr.

## Ergebnisse lesbar

| Plattform | Befund | Abrufbar | Bedingungen |
|---|---|---|---|
| `fi-huutokaupat` | Detail-API mit Geboten; nach Ablauf geleert | unter 11 Tagen, Dauer offen | Nutzungsbedingungen beschränken das Kopieren |
| `cz-portaldrazeb` | Liste und Detailseite mit Gebotsverlauf | rund 2 Wochen | JSON enthält Bankkonten der Bieter: nie roh speichern |
| `hu-mnv` | abgelaufene Auktionen mit Höchstgebot | 30 Tage | |
| `se-kronofogden` | „Slutpris“, „Osåld“, „Utgår“ | rund 4–5 Wochen | |
| `at-edikte` | Zuschlag mit Betrag, „kein Bietanbot“, Überbot | rund 1–2 Monate (geschlossen) | |
| `pt-eleiloes` | Höchstgebot je Auktion; unter Mindestwert nur bedingt | rund 3 Monate | robots.txt sperrt `/api/` |
| `gb-auctionhouse` | „Sold for“, „Last Bid“, „No Bids“ | mind. 12 Monate | |
| `us-bid4assets` | Zuschlag und Gebotszahl | seit 2020 | AGB nicht lesbar (403) |
| `fr-avoventes` | „Adjugé“ bei rund 2/3 | seit 2020 | |
| `fr-licitor` | Preis nur an einigen Gerichten | Jahre | Weitergabe je Verkauf nur bis Ende der 10-Tage-Frist |
| `dga-ag` | nur verkaufte Lose; Online-Lose (diia.de) auch „Ohne Gebot“ | seit 2020 / letzte Termine | |
| `agi` | Ausgang und Zuschlagspreis in der genutzten API | Jahre | AGB verbieten automatisierten Massenabruf |
| `boe` | Höchstgebot oder „Sin puja“ | seit 2015/16 | robots.txt `Disallow: /` |
| `bg-zapori` | Endpreis im öffentlichen Reiter „vergangene Auktionen“; ohne Anmeldung kein Bieter. Die Zahl der Anmeldungen stimmt nur in der Bekanntmachungsliste, der Einzelabruf liefert 0 | seit 2023 | keine gefunden; robots.txt erlaubt alles |
| `ca-ontariotaxsales` | Objektseite: Ausgang und Zuschlagsbetrag, nur bei offenen Inseraten | seit 2023 | keine Nutzungsbedingungen gefunden; die Ergebnistabelle zeigt Nicht-Mitgliedern keine Beträge |

## Teilweise

- `gb-auctionhouse`: gelesen werden nur die Online-Lose (Liste der Filiale, Zuordnung über die Losnummer). Die Saalauktionen stehen nur in einem eingebetteten Rahmen von `auctioneertemplates.eigroup.co.uk`, dessen robots.txt alles sperrt.
- `dga-ag`: gelesen werden nur die Online-Lose (Auktionsliste auf diia.de, Zuordnung über Auktionstag, Losnummer und Postleitzahl; diia.de führt nur die letzten beendeten Auktionen auf). Die Lose der übrigen Häuser haben keinen gespeicherten Termin und kommen deshalb nie zur Ergebnisprüfung, obwohl die Ergebnisliste auf dga-ag.de die verkauften mit Erlös nennt.
- `ca-ontariotaxsales`: Nur-Mitglieder-Inserate zeigen auf der Objektseite kein Ergebnis (59,95 CAD/Monat); deren Ausgang aus der JSON-Liste hinter der Tabelle wird nicht gelesen, weil die Seite ihn verbirgt.
- `bg-zapori`: ohne Preis und mit Anmeldungen bleibt offen, ob geboten wurde; solche Auktionen enden als „Ergebnis nicht veröffentlicht“.

## Offen

- `biddit`: freigegeben (31.12.2026) trotz Nutzungsbedingungen I.3 („de reproduire, copier,
  vendre ou exploiter de quelque manière que ce soit la Plateforme BIDDIT, les Services ou les
  Annonces“), ohne technische Sperren zu umgehen; noch nicht umgesetzt. An echten Losen
  ungeprüft: die Firewall wies vom Prüfrechner aus auch die Listenabfrage des bestehenden
  Crawlers ab (HTTP 200, „The requested URL was rejected“). Laut Datenschutzerklärung stehen
  Ergebnisse 1 Monat auf der Seite; das Frontend kennt die Stände `ENDED`/`SOLD` und das Feld
  `sellingPrice`. robots.txt sperrt die API nicht.
- `pl-komornik`: Ergebnisse nicht lesbar. Die öffentliche Losseite (`/licytacje/{id}/{slug}`)
  rendert erst im Browser und lädt ihre Daten von `/services/item-back/rest/item/{id}`; dort steht
  laut Seitencode ein `auctionStatus` (u. a. `KNOCKED`, `NOT_EVENTUATED`, `REMIT_TO_COURT`,
  `CANCELLED`). Ein einzelner anonymer Abruf am 31.12.2026 mit dem User-Agent des Crawlers wurde mit
  der Sperrseite „Strona zablokowana“ (HTTP 500) beantwortet; nicht umgangen. Ob Preis und Status
  dort öffentlich sind, bleibt ungeprüft. Regulamin 10.0 (ab 11.06.2026, `/regulamin`) verbietet
  unter Nr. 3 Bots, Crawler und Skripte sowie vermittelnde Dienste; das trifft auch den bestehenden
  Crawler. Der Betreiber hat das Lesen ohne Umgehen technischer Sperren freigegeben (31.12.2026).

## Kein Ergebnis (`resultsUnavailable`)

`zvg-portal`, `zvbawu`, `mv-zvgcom`, `dk-tvangsauktioner`, `is-syslumenn` (nur „verkauft“),
`si-sodnedrazbe` (nur für Bieter), `ba-pravosudje`, `bg-bcpea`, `gr-eauction24`,
`ee-oksjonikeskus` (nur für Teilnehmer), `kip`, `bima`, `bg-alo`, `bg-bulgarianhouse`
(die letzten vier sind überwiegend keine Auktionen).

## Nebenbefunde

- `ee-oksjonikeskus`: AGB 2.6 verbieten Skriptzugriffe ohne schriftliche Erlaubnis; der
  bestehende Crawler greift per Skript zu.

## Reihenfolge (Vorschlag)

1. Kurze Fristen: `cz-portaldrazeb`, `hu-mnv`, `se-kronofogden`, `at-edikte`.
2. `gb-auctionhouse`, `us-bid4assets`, `fr-avoventes`, `dga-ag`.
3. Trotz entgegenstehender Bedingungen freigegeben (31.12.2026), ohne technische Sperren zu umgehen:
   `fi-huutokaupat`, `pt-eleiloes`, `fr-licitor`, `agi`, `boe`.
4. `resultsUnavailable` für die Quellen ohne Ergebnis; offene und teilweise einzeln klären.
