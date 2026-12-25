# Feature Specification: Bedienelemente, Fehleransagen, Farben und Raster an DESIGN.md angleichen

**Feature Branch**: `009-ui-consistency` · **Created**: 2026-12-25 · **Status**: Draft

**Input**: "UI an DESIGN.md angleichen, Teil 2: rohe Formularelemente, `role="alert"`, feste Farben, Überschriften, Seitenbreiten, Breakpoints."

## User Scenarios & Testing

### User Story 1 - Fehler werden angesagt (P1)

Wer einen Screenreader nutzt, erfährt von jedem Fehler, sobald er erscheint.

**Independent Test**: Jede Fehlermeldung trägt `role="alert"`.

1. **Given** eine fehlgeschlagene Aktion oder ein Ladefehler, **When** die Meldung erscheint, **Then** wird sie angesagt.

### User Story 2 - Bedienelemente verhalten sich überall gleich (P2)

Alle Buttons, Auswahlfelder und Textfelder außerhalb der Karte kommen aus den gemeinsamen Komponenten, mit demselben Tastaturfokus.

**Independent Test**: Suche, Header, Merkliste, Fotogalerie und Settings mit der Tastatur bedienen.

1. **Given** ein bisher selbst gebautes Element, **When** es ersetzt ist, **Then** tut es dasselbe wie vorher und sieht im Wesentlichen gleich aus.
2. **Given** die Umschalter für Sprache, Währung und Theme, **When** eine Auswahl getroffen wird, **Then** wirkt sie wie vorher.

### User Story 3 - Farben, Überschriften und Raster folgen den Regeln (P3)

1. **Given** hell oder dunkel, **When** Detailseite und Info-Boxen angezeigt werden, **Then** folgen die Farben dem Theme.
2. **Given** eine beliebige Seite, **Then** nutzen Überschriften die drei Stufen und der Inhalt eine der drei Breiten.

### Edge Cases

- Ein gesperrtes Element bleibt gesperrt.
- Ein Button in einem Formular löst nicht versehentlich das Absenden aus.
- Lange Texte in Listenzeilen dürfen weiter umbrechen oder abgeschnitten werden wie bisher.

## Requirements

- **FR-001**: Jede Fehlermeldung MUSS `role="alert"` tragen.
- **FR-002**: Außerhalb der Karten-Overlays und `components/ui/` DARF es kein rohes `<button>`, `<select>`, `<textarea>`, `<input>` geben.
- **FR-003**: Außerhalb der Ausnahmen DARF es keine festen Farben geben.
- **FR-004**: Überschriften MÜSSEN den drei Stufen folgen, Seiteninhalte den drei Breiten, Umbrüche `sm` und `md`.
- **FR-005**: `DESIGN.md` MUSS die dunkle Fotoansicht als Ausnahme nennen.
- **FR-006**: Kein Verhalten ändert sich.

## Success Criteria

- **SC-001**: Eine Suche über den Code findet keine der in FR-001 bis FR-004 genannten Abweichungen.
- **SC-002**: Alle bisherigen Tests bleiben grün.

## Assumptions

- Die Detailseiten-Ausnahmen aus `DESIGN.md` bleiben.
- Sortierköpfe, Listenzeilen und Segmente bleiben optisch wie bisher.
