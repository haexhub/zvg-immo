# Spec: Foto-Vollansicht auf dem Dialog aus haex-ui

## User Story

Als Nutzer öffne ich ein Objektfoto groß und bediene die Ansicht wie andere Dialoge.

## Acceptance Scenarios

1. **Given** die Fotos eines Objekts, **When** ich eines anklicke, **Then** öffnet die Vollansicht bei diesem Foto, der Fokus liegt auf „Schließen“.
2. **Given** die offene Ansicht, **When** ich Escape, „Schließen“ oder den Hintergrund betätige, **Then** schließt sie und der Fokus kehrt auf das angeklickte Foto zurück.
3. **Given** die offene Ansicht, **Then** bleibt Tab in der Ansicht, die Seite dahinter scrollt nicht, Pfeiltasten blättern.

## Requirements

- Aussehen (dunkler Grund, weiße Bedienelemente) und Blättern bleiben.
- Fokusfang, Escape und Scrollsperre kommen aus dem Baustein.
- Die offene Ansicht lässt sich mit zwei Fingern heranzoomen. Nicht auf einem echten Gerät geprüft; offen ist auch, ob eine seitliche Zwei-Finger-Geste dabei das Foto wechselt.
- Ist die Seite herangezoomt, lässt sich der Ausschnitt mit einem Finger in alle Richtungen verschieben und es wird nicht geblättert. Nicht auf einem echten Gerät geprüft.

## Out of Scope

Ortssuche (haex-ui hat keinen Baustein für freien Text mit Vorschlägen), Austausch des Foto-Schiebers.
