# Spec: Preisfilter mit Startgebot als Ersatz

## User Story

Als Suchende sehe ich bei einem Preisfilter auch Auktionen, deren Quelle nur ein Startgebot nennt (z. B. Estland, Litauen).

## Acceptance Scenarios

1. **Given** eine Auktion ohne Marktwert, **When** ihr Startgebot (in Euro) im gefilterten Bereich liegt, **Then** erscheint sie in Liste, Karte und Alerts.
2. **Given** eine Auktion mit Marktwert, **Then** zählt nur dieser.
3. **Given** eine Auktion ohne Marktwert und Startgebot, **Then** filtert ein Preisfilter sie weiterhin aus.

## Requirements

- Die Oberfläche zeigt, dass der Preis ein Startgebot ist: Karte (vorhanden), Filterbeschriftung, Alert-Mail.

## Out of Scope

Sortierung nach Preis, öffentliche Daten-API, aktuelles Gebot.
