# Spec: Betriebs-Dashboard mit Kennzahlen

## User Story

Als Admin sehe ich auf einer Seite, ob der Server genug Platz und Leistung hat und ob die Verarbeitung vorankommt, damit ich handle, bevor etwas stehen bleibt. Anlass: Ein Detailabruf scheiterte mit `ENOSPC`.

Ausgangslage am 31.12.2026: 384 von 503 GB belegt; Storage 170 GB (am 01.01.2027 gemessen: Fotos 66 GiB, Roharchiv 92 GiB), Datenbank 106 GB (davon OSM-Elemente 86 GB, Beobachtungen 15 GB), App-Cache 43 GB.

## Acceptance Scenarios

1. **Given** die Seite „Dashboard“ unter „Betrieb“, **Then** stehen oben die Server-Kacheln Speicherplatz, Arbeitsspeicher, Swap, CPU-Last und App-Neustarts der letzten 24 Stunden, jede mit aktuellem Wert und Ampel.
2. **Given** der Speicherplatz, **Then** sehe ich die Aufteilung in Datenbank (mit den größten Tabellen), App-Cache und Sonstiges; getrennt davon die Größe von Fotos und Roharchiv im Objektspeicher.
3. **Given** mindestens eine Woche Verlauf, **Then** steht beim Speicherplatz, in wie vielen Tagen die Platte beim jetzigen Zuwachs voll ist.
4. **Given** eine überschrittene Schwelle, **Then** erscheint sie auch in der Problemliste auf `/settings`.
5. **Given** der Abschnitt Verarbeitung, **Then** sehe ich für 24 Stunden, 7 Tage oder 30 Tage: abgerufene Details, erfolgreiche und fehlgeschlagene KI-Aufrufe, Ablehnungsquote je Modell, KI-Kosten und Fehler nach Art.
6. **Given** der Rückstand, **Then** sehe ich je Land die offenen Auktionen je Stufe, die Veränderung im Zeitraum und bei sinkendem Rückstand, wann er beim jetzigen Tempo abgearbeitet ist.

## Schwellen

| Kennzahl | Warnung | Kritisch |
|---|---|---|
| Speicherplatz belegt | ab 80 % | ab 90 % |
| Arbeitsspeicher belegt | ab 85 % | ab 95 % |
| Swap belegt | ab 50 % | ab 80 % |
| CPU-Last (15 min) je Kern | ab 1,5 | ab 2,5 |
| App-Neustarts in 24 h | ab 5 | ab 15 |

## Requirements

- Die Werte liest die App selbst; an Ansible und Host ändert sich nichts.
- Teure Größen (Fotos, Roharchiv, Tabellen, Cache) werden höchstens einmal je Stunde ermittelt, nie beim Öffnen der Seite. Die Seite zeigt, von wann sie sind.
- Für Verlauf und Prognose speichert die App stündlich eine Messung und behält sie 90 Tage.
- Unbekanntes wird nie als Null oder „alles in Ordnung“ gezeigt: Ein nicht lesbarer Wert heißt „nicht verfügbar“, die Problemliste nennt die Serverwerte dann als nicht geprüft, und fehlt bei Aufrufen der Preis, ist die Kostensumme als unvollständig gekennzeichnet.
- Liegt die letzte Messung mehr als zwei Tage zurück, gibt es keine Prognose.
- Die Belegung der Platte rechnet mit dem belegten Platz zum Zeitpunkt der Messung.
- Fotos und Roharchiv liegen seit dem 01.01.2027 in S3 und zählen nicht zur Platte.
- Lässt sich eine Größe nicht lesen, steht dort „nicht verfügbar“, die übrigen bleiben sichtbar.
- Fehler nach Art reichen höchstens 14 Tage zurück, so lange bewahrt die App sie auf; die Seite sagt das bei 30 Tagen.
- Der Rückstand umfasst Crawling, KI-Extraktion und OSM-Daten. Übersetzungen entstehen bei Bedarf und zählen nicht.
- Texte in Deutsch und Englisch.

## Out of Scope

Daten löschen oder aufräumen, Kennzahlen anderer Dienste auf dem Host, Benachrichtigung per Mail, frei einstellbare Schwellen.
