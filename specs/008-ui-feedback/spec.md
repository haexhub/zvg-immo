# Feature Specification: Zustandsfarben, Löschbestätigung und Löschbuttons vereinheitlichen

**Feature Branch**: `008-ui-feedback`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "UI an DESIGN.md angleichen, Teil 1: Zustandsfarben für Erfolg und Warnung, gemeinsamer Bestätigungsdialog, einheitliche Löschbuttons."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Erfolg und Warnung sehen überall gleich aus (Priority: P1)

Wer die Anwendung nutzt oder verwaltet, erkennt an der Farbe, ob etwas
gelungen ist oder Aufmerksamkeit braucht, und zwar auf jeder Seite gleich, hell
wie dunkel.

**Why this priority**: Betrifft die meisten Stellen. Heute gibt es je Stelle
eigene Abstufungen, manche ohne dunkle Variante.

**Independent Test**: Anmeldeseite, Settings und Auktions-Detailseite in hellem
und dunklem Modus öffnen und Erfolgs- und Warnzustände vergleichen.

**Acceptance Scenarios**:

1. **Given** eine gelungene Aktion, **When** die Meldung erscheint, **Then** trägt sie die eine Erfolgsfarbe.
2. **Given** ein Zustand, der Aufmerksamkeit braucht, **When** er angezeigt wird, **Then** trägt er die eine Warnfarbe.
3. **Given** der dunkle Modus, **When** eine dieser Anzeigen sichtbar ist, **Then** bleibt sie lesbar.

---

### User Story 2 - Löschen wird in einem Dialog der Anwendung bestätigt (Priority: P2)

Wer Daten löscht, sieht vorher einen Dialog im Erscheinungsbild der Anwendung,
der benennt, was verloren geht, und kann abbrechen.

**Why this priority**: Schützt vor Datenverlust; die Bestätigung existiert
heute schon, nur als Browserdialog.

**Independent Test**: Jede der vier Löschaktionen auslösen, einmal abbrechen,
einmal bestätigen.

**Acceptance Scenarios**:

1. **Given** eine der vier Löschaktionen (Länderarchiv, Anwalt, LLM-Profil, Auktionsversionen), **When** sie ausgelöst wird, **Then** öffnet sich der Dialog mit dem bisherigen Bestätigungstext und nichts ist gelöscht.
2. **Given** der offene Dialog, **When** abgebrochen oder Escape gedrückt wird, **Then** bleibt alles erhalten.
3. **Given** der offene Dialog, **When** bestätigt wird, **Then** wird genau das benannte Objekt gelöscht.

---

### User Story 3 - Löschbuttons sind als solche erkennbar (Priority: P3)

Jeder Button, der etwas löscht oder entfernt, ist auf den ersten Blick als
solcher erkennbar, ohne ihn zu überfahren, auch auf Touch-Geräten.

**Why this priority**: Reine Darstellung, kein Verhalten.

**Independent Test**: Anwaltsliste, LLM-Profile, LLM-Zuweisungen und Merkliste
öffnen.

**Acceptance Scenarios**:

1. **Given** eine Listenzeile mit Lösch- oder Entfernen-Button, **When** die Liste angezeigt wird, **Then** ist der Button als destruktiv gestaltet.

### Edge Cases

- Der Dialog ist offen und es wird ein zweites Mal geklickt: Es wird höchstens einmal gelöscht.
- Die Auswahl der Auktionsversionen ändert sich, während der Dialog offen ist: Der Dialog ist modal, die Auswahl kann nicht geändert werden.
- Das Löschen schlägt fehl: Die Fehlermeldung erscheint wie bisher neben der Aktion.
- Die Archiv-Löschung eines Landes läuft länger: Der Button zeigt wie bisher, dass sie läuft.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Es MUSS je genau eine Erfolgs- und eine Warnfarbe als benannte Rolle geben, mit je einem Wert für hell und dunkel.
- **FR-002**: Alle Anzeigen von Erfolg und Warnung MÜSSEN diese Rollen verwenden.
- **FR-003**: Es MUSS einen gemeinsamen Bestätigungsdialog geben, der den Text der Aktion zeigt, Abbrechen und Bestätigen anbietet, bei Escape abbricht und den Tastaturfokus im Dialog hält.
- **FR-004**: Die vier heutigen Browser-Bestätigungen MÜSSEN durch diesen Dialog ersetzt werden; gelöscht wird erst nach der Bestätigung.
- **FR-005**: Jeder Lösch- und Entfernen-Button MUSS als destruktiv gestaltet sein.
- **FR-006**: Alle neuen sichtbaren Texte MÜSSEN auf Deutsch und Englisch vorliegen.
- **FR-007**: Der Popup-Button auf der Karte MUSS wie eine normale Hauptaktion aussehen.
- **FR-008**: `DESIGN.md` MUSS das Markenlogo als Ausnahme (Amber) nennen und festhalten, dass eine Bestätigung nur bei Datenverlust nötig ist.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Außerhalb der in `DESIGN.md` genannten Ausnahmen gibt es keine feste grüne oder gelbe Farbangabe mehr.
- **SC-002**: Keine Löschaktion nutzt mehr den Browserdialog.
- **SC-003**: Alle vier bestätigten Löschaktionen lassen sich ohne Datenverlust abbrechen.
- **SC-004**: Alle Lösch- und Entfernen-Buttons sind ohne Überfahren erkennbar.

## Assumptions

- Das Verhalten hinter den Löschaktionen bleibt unverändert.
- "Aus Merkliste entfernen" und "Modell aus Zuweisung entfernen" bekommen keine Rückfrage, weil sie sofort wiederherstellbar sind.
- "Reset" und "Logout" der Provider-Anmeldungen sind keine Löschbuttons.
- Nicht Teil dieses Schritts: übrige feste Farben (slate, sky, gray), rohe Formularelemente, `role="alert"`, Überschriften, Seitenbreiten.
