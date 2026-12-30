# Spec: Crawl beim Aktivieren eines Landes

## User Story

Als Admin aktiviere ich ein Land und sehe seine Auktionen, ohne auf den nächsten geplanten Lauf zu warten oder einen Start-Button zu suchen.

## Acceptance Scenarios

1. **Given** ein inaktives Land, **When** ich seinen Schalter in der Ländertabelle einschalte und das Speichern gelingt, **Then** startet ein Crawl nur für dieses Land, ohne KI-Extraktion.
2. **Given** ein laufender Crawl-Lauf, **When** ich ein Land aktiviere, **Then** wird sein Crawl dahinter eingereiht.
3. **Given** das Speichern oder der Start schlägt fehl, **Then** sehe ich die Fehlermeldung an der Ländertabelle.
4. **Given** ein aktives Land, **When** ich es ausschalte, **Then** startet nichts.
5. **Given** die Länderseite im Schritt „Crawling“, **Then** heißt der Button „Jetzt crawlen“ statt „Alles neu verarbeiten“, und die Rückfrage passt auch zu einem Land ohne Auktionen.

## Requirements

- Der Start nutzt den vorhandenen Länder-Crawl (POST `/api/settings/countries/[code]/enrich`).
- Der Start gilt als manuell: Er läuft auch bei ausgeschalteter Crawling-Automatik.
- Texte in Deutsch und Englisch.
- Im Schritt „KI-Extraktion“ bleiben Beschriftung und Rückfrage unverändert.

## Out of Scope

Aktivieren direkt über die API (PUT `/api/settings/countries`) startet nichts. Zeitpläne bleiben unverändert.
