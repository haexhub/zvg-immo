# Feature Specification: Diagramme auf Farb-Tokens

**Feature Branch**: `chart-tokens` · **Created**: 2026-12-25

**Input**: "Die Diagramme kommen auf die Tokens, mit Hell- und Dunkelwerten; die Ausnahme fällt weg. Das Lot-Popover bleibt Ausnahme."

## User Story (P1): Diagramme sind in hell und dunkel lesbar

1. **Given** das dunkle Design, **Then** nutzen Achsen, Gitter, Legende und Tooltip der drei Diagramme (Klima, Tagesstatus, KI-Kosten) dunkle Flächen- und helle Textfarben.
2. **Given** ein offenes Diagramm, **When** das Design wechselt, **Then** zeichnet es sich ohne Neuladen um.
3. **Given** der Tagesstatus, **Then** nutzt jeder Zustand denselben Token wie der Statusbalken der Länderseiten („open“ als Linie voll deckend).

## Requirements

- **FR-001**: Kein Farbwert steht in einer Diagramm-Komponente; alle kommen aus der Theme-Datei.
- **FR-002**: Die Serienfarben bestehen die Palettenprüfung in hell und dunkel.
- **FR-003**: Daten, Diagrammtypen und Achsen bleiben unverändert.

## Success Criteria

- Die Design-Prüfung läuft ohne Ausnahme für Diagramme und meldet nichts.

## Out of Scope

Lot-Popover; die zwei Y-Achsen der Klimagrafik.
