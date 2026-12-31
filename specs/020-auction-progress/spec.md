# Spec: Fortschritt je Auktion auf der Länderseite

## User Story

Als Admin sehe ich in der Liste eines Landes bei jeder Auktion, was gerade mit ihr geschieht und wie weit sie ist, damit ich erkenne, ob ein Lauf arbeitet, wartet oder hängt. Welchen Zustand ich gefiltert habe, sehe ich auf den ersten Blick.

## Acceptance Scenarios

1. **Given** ein laufender Reprocess-Lauf, **When** ich „KI-Extraktion“ eines Landes öffne, **Then** steht bei jeder gerade bearbeiteten Auktion der aktuelle Schritt mit Nummer (z. B. „3/4 KI fragt claude-sonnet-5-6“) und die Dauer seit Beginn des Schritts.
2. **Given** ein laufender Crawl (Enrich), **When** ich „Crawling“ öffne, **Then** steht dort dasselbe mit den Schritten des Crawls.
3. **Given** die offene Liste, **When** eine Auktion den Schritt wechselt, **Then** ändert sich die Anzeige innerhalb weniger Sekunden ohne Neuladen.
4. **Given** bearbeitete Auktionen, **Then** stehen sie in einem Block „Gerade in Arbeit“ über der Liste, unabhängig von Filter, Seite und Sortierung.
5. **Given** eine Auktion, die ein laufender Lauf noch vor sich hat, **Then** steht dort „wartet“.
6. **Given** ein laufender Lauf und eine offene Auktion, die er nicht (mehr) bearbeitet (z. B. Budget erschöpft), **Then** steht dort „nicht eingeplant“. Läuft kein Lauf oder sammelt er seine Auktionen noch (Listen-Crawl, Warteschlange), steht dort nichts.
7. **Given** eine Auktion, deren Bearbeitung endet, **Then** steht dort „fertig“ oder „fehlgeschlagen“, bis die Liste neu geladen wird, höchstens aber zehn Minuten nach Ende des Laufs.
8. **Given** ein abgelehnter KI-Aufruf und ein hinterlegtes Fallback-Modell, **Then** nennt der Schritt das Modell, das jetzt gefragt wird, und die Zahl der Ablehnungen davor.
9. **Given** die Liste „Fehler“, **Then** steht bei jeder Auktion, wann der angezeigte Fehler auftrat (Datum und Uhrzeit), damit ich erkenne, ob er noch aktuell ist. Nach dieser Spalte kann ich sortieren, außer dort, wo auch die Fehlermeldung nicht sortierbar ist (KI-Extraktion).
10. **Given** die Zustandsfilter „Fehler“, „Offen“, „In Arbeit“ und „Fertig“, **Then** ist der gewählte in der Primärfarbe gefüllt.

## Schritte

| Stufe | Schritte |
|---|---|
| KI-Extraktion | 1. Dokumente laden, 2. Text lesen (bei Scans Texterkennung), 3. KI fragen, 4. Speichern |
| Crawling | 1. Detailseite abrufen, 2. Dokumente laden, 3. Fotos verarbeiten, 4. Speichern |

Ein Schritt, den eine Auktion nicht braucht (keine Dokumente, keine Fotos), wird übersprungen.

## Requirements

- Die Spalte „Fortschritt“ gibt es bei „KI-Extraktion“ und „Crawling“.
- Sie gilt für geplante und manuelle Läufe, auch wenn mehrere gleichzeitig laufen.
- Der Stand lebt im Speicher der App, ohne Änderung am Datenbankschema. Nach einem Neustart zeigt die Liste nur, was danach wieder läuft.
- Abgefragt wird, solange die Liste offen ist, damit auch geplante Läufe erscheinen; die Abfrage liest nur den Arbeitsspeicher. Die teuren Länderzähler werden dafür nicht neu berechnet.
- Der Zeitstempel gilt für die Fehlerlisten aller Stufen, die einen Zeitpunkt kennen; ist keiner gespeichert, bleibt das Feld leer.
- Texte in Deutsch und Englisch.

## Out of Scope

Fortschritt für Übersetzung und OSM-Daten, Fortschritt in Prozent, Restzeitschätzung, Abbrechen einzelner Auktionen, Verlauf vergangener Schritte.
