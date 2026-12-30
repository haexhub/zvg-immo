# Spec: Laufende Crawls in der Länderübersicht

## User Story

Als Admin sehe ich in der Ländertabelle, für welche Länder gerade gecrawlt wird, damit ich nicht rätsle, ob etwas passiert, und keinen zweiten Lauf anstoße.

## Acceptance Scenarios

1. **Given** ein laufender Crawl eines Landes, **When** ich die Länderübersicht öffne, **Then** steht in seiner Spalte „Crawling“ „Läuft“ mit drehendem Symbol.
2. **Given** ein Crawl, der hinter einem anderen wartet, **Then** steht dort „Eingereiht“.
3. **Given** die offene Übersicht, **When** ein Crawl beginnt oder endet, **Then** ändert sich die Anzeige ohne Neuladen der Seite.
4. **Given** ein Land ohne Auktionen, dessen Crawl läuft, **Then** steht „Läuft“ statt „Keine Auktionen“.

## Requirements

- Als Crawl zählen der Anreicherungslauf (geplant oder manuell, samt Detailabruf) und der stündliche Listen-Abruf.
- Ein Lauf über alle Länder markiert jedes Land, an dem er gerade arbeitet oder das er noch vor sich hat, als „Läuft“.
- Der Stand lebt im Speicher der App; nach einem Neustart läuft auch nichts mehr.
- Texte in Deutsch und Englisch.

## Out of Scope

Fortschritt in Prozent, Abbrechen eines Laufs, Anzeige für KI-Extraktion, Übersetzung und OSM.
