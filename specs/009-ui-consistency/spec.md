# Feature Specification: Fehleransagen, Farben und Raster an DESIGN.md angleichen

**Feature Branch**: `009-ui-consistency` · **Created**: 2026-12-25 · **Status**: Draft

**Input**: "UI an DESIGN.md angleichen, Teil 2: rohe Formularelemente, `role="alert"`, feste Farben, Überschriften, Seitenbreiten, Breakpoints."

## User Scenarios & Testing

### User Story 1 - Fehler werden angesagt (P1)

Wer einen Screenreader nutzt, erfährt von jedem Fehler, sobald er erscheint.

**Independent Test**: Jede Fehlermeldung trägt `role="alert"`.

1. **Given** eine fehlgeschlagene Aktion oder ein Ladefehler, **When** die Meldung erscheint, **Then** wird sie angesagt.

### User Story 2 - Farben, Überschriften und Raster folgen den Regeln (P2)

1. **Given** hell oder dunkel, **When** Detailseite und Info-Boxen angezeigt werden, **Then** folgen die Farben dem Theme.
2. **Given** eine beliebige Seite, **Then** nutzen Überschriften die drei Stufen und der Inhalt eine der drei Breiten.

## Requirements

- **FR-001**: Jede Fehlermeldung MUSS `role="alert"` tragen.
- **FR-002**: Entfällt (rohe Formularelemente): Sie werden mit dem geplanten Wechsel auf `@haex-space/ui` ersetzt.
- **FR-003**: Außerhalb der Ausnahmen DARF es keine festen Farben geben.
- **FR-004**: Überschriften MÜSSEN den drei Stufen folgen, Seiteninhalte den drei Breiten, Umbrüche `sm` und `md`.
- **FR-005**: `DESIGN.md` MUSS die dunkle Fotoansicht als Ausnahme nennen.
- **FR-006**: Kein Verhalten ändert sich.

## Success Criteria

- **SC-001**: Eine Suche über den Code findet keine der in FR-001, FR-003 und FR-004 genannten Abweichungen.
- **SC-002**: Alle bisherigen Tests bleiben grün.

## Assumptions

- Die Detailseiten-Ausnahmen aus `DESIGN.md` bleiben.
