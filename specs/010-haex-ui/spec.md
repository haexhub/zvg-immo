# Feature Specification: zvg-immo auf die gemeinsame UI-Schicht haex-ui umstellen

**Feature Branch**: `010-haex-ui` · **Created**: 2026-12-25 · **Status**: Draft

**Input**: "haex-ui aus haextension für alle Komponenten integrieren. Jede App soll eigene Farben und Tokens definieren und nutzen können."

## User Scenarios & Testing

### User Story 1 - Eine App darf eigene Farben und Tokens haben (P1)

Voraussetzung in haex-ui (Repository `haextension`, `packages/haex-ui`): Eine App, die die Schicht nutzt, kann Tokens überschreiben und eigene ergänzen. Heute verbieten das `DESIGN.md` und die Design-Prüfung der Schicht.

**Independent Test**: Eine App überschreibt `primary` und ergänzt ein eigenes Token; beides wirkt hell und dunkel, und die Design-Prüfung meldet nichts.

1. **Given** eine App ohne eigene Werte, **Then** sieht sie aus wie bisher.
2. **Given** eine App mit eigenen Werten, **Then** nutzen die Komponenten der Schicht diese Werte.
3. **Given** eine Extension, der der Host Farben sendet, **Then** gelten für gesendete Tokens die Werte des Hosts; die übrigen Werte der App, auch eigene Tokens, bleiben.
4. **Given** eine Komponente mit fester Farbe außerhalb der Token-Definition, **Then** meldet die Design-Prüfung sie weiterhin.

### User Story 2 - zvg-immo nutzt die Komponenten von haex-ui (P2)

**Independent Test**: Suche, Detailseite, Konto, Anmeldung und Settings bedienen, hell und dunkel, schmal und breit.

1. **Given** eine Funktion, die heute da ist, **When** die Umstellung fertig ist, **Then** tut sie dasselbe.
2. **Given** ein bisher selbst gebauter Button, ein Auswahl- oder Textfeld außerhalb der Karte, **Then** kommt es aus der Schicht.
3. **Given** ein Bildschirm schmaler als `md`, **Then** sind Liste, Karte, Filter und Tabellen weiter bedienbar, auch mit den dort größeren Elementen der Schicht.

### User Story 3 - zvg-immo pflegt keine eigenen Kopien mehr (P3)

1. **Given** die Umstellung, **Then** gibt es keine eigene Komponente, die eine der Schicht doppelt, und `DESIGN.md` verweist mit `Extends` auf die Schicht.

### Edge Cases

- Ein Baustein, den es nur in zvg-immo gibt (Akkordeon, Bestätigungsfunktion), wird zuerst in der Schicht ergänzt, wenn er dort fehlt.
- `secondary` und `accent` bedeuten in der Schicht etwas anderes als heute in zvg-immo; jede Verwendung wird geprüft.
- Die Ausnahmen für Karte, Merk-Herz, Logo und Fotoansicht bleiben.

## Requirements

- **FR-001**: haex-ui MUSS einer App erlauben, Tokens zu überschreiben und eigene zu definieren, und dies in seinem `DESIGN.md` beschreiben.
- **FR-002**: Ohne eigene Werte DARF sich das Aussehen bestehender Apps nicht ändern.
- **FR-003**: zvg-immo MUSS die Komponenten der veröffentlichten Schicht nutzen.
- **FR-004**: zvg-immo behält seine heutigen Farbwerte für hell und dunkel.
- **FR-005**: Alle Texte, auch die der Schicht, erscheinen in der gewählten Sprache.
- **FR-006**: Kein Verhalten von zvg-immo ändert sich.

## Success Criteria

- **SC-001**: In zvg-immo liegt keine Komponente mehr, die es in der Schicht gibt.
- **SC-002**: Alle bisherigen Tests bleiben grün.
- **SC-003**: Keine Seite scrollt bei 360 px Breite horizontal.

## Assumptions

- zvg-immo übernimmt Komponenten, Abstände und Radien der Schicht, aber nicht deren Farben (FR-004; vom Nutzer bestätigt am 2026-12-25).
- Die Änderung an haex-ui wird vor der Umstellung als neue Version veröffentlicht.
- Teil 2 der Angleichung (PR #588) ist gemergt, bevor die Umstellung beginnt.
