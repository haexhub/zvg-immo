# Spec: Bestätigungsdialog und Reiter aus haex-ui

## User Story

Als Nutzer sehe und bediene ich den Bestätigungsdialog und die Reiter der Freizeit-Profile wie die übrigen Bausteine aus `@haex-space/ui`.

## Acceptance Scenarios

1. **Given** eine Löschaktion, **Then** fragt der Dialog wie bisher; „Abbrechen“ und Escape antworten „nein“, der Bestätigen-Button „ja“.
2. **Given** eine Frage mit eigenen Beschriftungen, **Then** zeigt der Dialog Titel und Button-Text des Aufrufers in der Standardfarbe, sonst destruktiv.
3. **Given** die Freizeit-Profile auf der Detailseite, **When** ich einen Reiter anklicke oder mit den Pfeiltasten wechsle, **Then** zeigt das Panel das gewählte Profil.
4. **Given** ein offenes Bearbeiten-Panel, **When** eine Lösch- oder Verwerfen-Frage erscheint, **Then** liegt sie über dem Panel und ist bedienbar (auf `main` lag sie darunter).
5. **Given** ein schmaler Bildschirm, **Then** brechen die Reiter um, statt über den Rand zu ragen.

## Requirements

- Verhalten und Texte bleiben; das Aussehen folgt haex-ui.
- `composables/useConfirm.ts` und seine Aufrufer bleiben unverändert.

## Out of Scope

Ortssuche, Foto-Vollansicht, Karten-Bedienelemente.
