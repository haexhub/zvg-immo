# Feature Specification: Settings-Seite neu aufbauen

**Feature Branch**: `011-settings-navigation` · **Created**: 2026-12-25 · **Status**: Draft

**Input**: "Die Settings-Seite ist grauenhaft zu bedienen und völlig unübersichtlich." Grundlage ist der am 2026-12-25 freigegebene klickbare Entwurf.

## User Scenarios & Testing

### User Story 1 - Jeder Bereich hat seinen Platz (P1)

Der Betreiber erreicht jeden Bereich über eine feste Navigation, statt eine lange Seite zu durchsuchen.

**Independent Test**: Jeden Eintrag öffnen, Seite neu laden, zurückgehen; jede heutige Funktion ist erreichbar.

1. **Given** eine angemeldete Sitzung, **Then** zeigt die Navigation drei Gruppen: Betrieb (Übersicht, Länder, Läufe), Einrichten (KI-Modelle, KI-Kosten, Lagedaten, Suchseite), Verwaltung (Anwälte, Nachrichten, Archiv, System).
2. **Given** ein geöffneter Bereich, **When** die Seite neu geladen oder der Zurück-Button benutzt wird, **Then** erscheint der erwartete Bereich.
3. **Given** keine Sitzung, **When** ein Bereich direkt aufgerufen wird, **Then** erscheint die Anmeldung und danach dieser Bereich.
4. **Given** ein schmaler Bildschirm, **Then** steckt die Navigation in einem ausklappbaren Menü.

### User Story 2 - Probleme eines Landes finden und beheben (P1)

**Independent Test**: Von der Ländertabelle mit einem Klick zu den fehlerhaften Auktionen eines Schritts und sie neu starten.

1. **Given** die Länderseite, **Then** zeigt eine Tabelle je Land den Stand von Crawling, KI-Extraktion, Übersetzung und OSM als Balken mit Fehler- oder Offen-Zahl, und lässt sich auf Länder mit Fehlern einschränken.
2. **Given** ein Balken, **When** er angeklickt wird, **Then** öffnet sich das Land mit diesem Schritt und dem dringendsten Zustand (Fehler vor Offen vor Fertig).
3. **Given** die Seite eines Landes, **Then** sind Schritte und Zustände wählbar, die Übersetzung je Zielsprache; die Auswahl steht in der Adresse.
4. **Given** der Zustand Fehler oder Offen mit mindestens einer Auktion, **Then** gibt es genau eine Hauptaktion, die die betroffene Anzahl nennt.
5. **Given** „Alles neu verarbeiten“ (nur Crawling und KI), **When** es geklickt wird, **Then** fragt ein Dialog nach und nennt Land und Schritt.
6. **Given** ein Land, **When** es in der Tabelle aktiviert oder deaktiviert wird, **Then** wirkt das sofort; schlägt das Speichern fehl, steht der alte Wert wieder da, mit Fehlermeldung.

### User Story 3 - Übersicht zeigt zuerst, was Aufmerksamkeit braucht (P2)

**Independent Test**: Mit fehlerhaften Auktionen, einem fehlgeschlagenen Lauf und gestoppter KI steht alles drei oben.

1. **Given** Probleme, **Then** stehen sie oben, jeweils mit „Ansehen“ und, wo möglich, einer Aktion: fehlerhafte Auktionen je Land und Schritt, fehlgeschlagene Läufe, Host- und Migrationsprobleme, fehlgeschlagene Mails, KI-Not-Aus aktiv.
2. **Given** kein Problem, **Then** sagt die Übersicht das.
3. **Given** eine Quelle, die nicht geladen werden kann, **Then** wird das genannt und nicht als „kein Problem“ dargestellt.
4. **Then** stehen beide Automatik-Schalter und der KI-Not-Aus zusammen, darunter der Gesamtstand je Schritt.
5. **Given** ein geklickter Not-Aus, **Then** wirkt er ohne Rückfrage.

### User Story 4 - Alle Läufe an einem Ort (P2)

**Independent Test**: Einen Lauf starten und seinen Fortschritt und sein Ergebnis auf der Seite „Läufe“ verfolgen.

1. **Then** listet „Läufe“ alle verfolgten Hintergrundaufgaben mit Zustand, Fortschritt oder letztem Ergebnis und Fehler.
2. **Given** eine Aufgabe, die über alle Länder startbar ist, **Then** hat sie „Starten“. Crawling verweist auf die Länder, die Foto-Auslagerung hat keine Aktion.
3. **Then** liegen Testlauf und KI-Batch-Aufträge ebenfalls hier.
4. **Then** zeigt der Kopf jeder Settings-Seite, wie viele Läufe aktiv sind, und führt hierher.

### User Story 5 - KI und Datenquellen einrichten (P3)

**Independent Test**: Einen Zugang anlegen, zuordnen und eine Datenquelle ändern, ohne andere Formulare zu sehen.

1. **Then** hat „KI-Modelle“ die Ansichten Verwendung, Zugänge und Grenzen; Grenzen enthält Aufrufe je Lauf, parallele Auktionen und Antwortlängen.
2. **Given** ein Zugang, ein Anwalt oder eine Datenquelle, **When** sie bearbeitet wird, **Then** öffnet sich ein Seitenpanel; die Liste zeigt nur Name, Zustand und Kerndaten.
3. **Given** ein Zugang mit Abo-Anmeldung (Claude, Abacus), **Then** steckt die Anmeldung im selben Panel; sie ist auch vor dem Anlegen des Zugangs möglich.
4. **Given** ungespeicherte Eingaben im Panel, **When** es geschlossen wird, **Then** fragt ein Dialog nach.

### User Story 6 - Häufigster Grund (P3)

1. **Given** fehlerhafte Auktionen bei Crawling oder KI, **Then** nennt die Übersicht den häufigsten Grund je Land.
2. **Given** kein ermittelbarer Grund, **Then** fehlt nur dieser Satz.

### Edge Cases

- Unbekanntes Land oder unbekannter Schritt in der Adresse: Hinweis mit Weg zurück zu den Ländern bzw. Standardauswahl.
- Sitzung läuft ab: Anmeldung erscheint an Ort und Stelle.
- Kein Land aktiv: Die Tabelle zeigt alle Länder als inaktiv, damit sie einschaltbar sind.
- Aktive Länder ohne Auktionen: „Keine Auktionen“ statt leerem Balken.

## Requirements

- **FR-001**: Jeder Bereich MUSS eine eigene Adresse haben; `/settings` zeigt die Übersicht.
- **FR-002**: Jede heutige Funktion MUSS erhalten und über die Navigation erreichbar sein.
- **FR-003**: Status MUSS als gestapelter Balken mit Zahl als Text erscheinen; Farbe ist nie der einzige Träger.
- **FR-004**: Schritt, Sprache und Zustand auf der Länderseite MÜSSEN in der Adresse stehen.
- **FR-005**: Eine Seite DARF nur die Daten laden, die sie zeigt; der Verlauf lädt erst auf der Länderseite.
- **FR-006**: Alle Texte MÜSSEN in Deutsch und Englisch vorliegen.
- **FR-007**: Alles MUSS per Tastatur bedienbar sein; der aktive Navigationseintrag ist als solcher ausgezeichnet.
- **FR-008**: Der Schutz der Admin-Schnittstellen DARF sich nicht ändern.

## Success Criteria

- **SC-001**: Von `/settings` sind die fehlerhaften Auktionen eines Problems mit einem Klick erreichbar, jeder andere Bereich ebenfalls.
- **SC-002**: Keine Settings-Seite scrollt bei 360 px Breite horizontal; Tabellen scrollen in ihrem Rahmen.
- **SC-003**: Ein Abgleich mit der Kartenliste in `CLAUDE.md` findet jede Funktion wieder.
- **SC-004**: Alle bisherigen Tests bleiben grün.

## Assumptions

- Nur die Settings-Seite; Suche, Detailseite, Konto und `/admin/auktion` folgen getrennt.
- Der Umbau kommt vor dem Wechsel auf haex-ui (`010-haex-ui`) und nutzt nur Bausteine, die es dort auch gibt.
- Abweichung vom Entwurf: „Starten“ gibt es nur, wo heute ein Start über alle Länder möglich ist.
