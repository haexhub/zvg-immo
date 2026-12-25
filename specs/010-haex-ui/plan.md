# Implementation Plan: zvg-immo auf haex-ui umstellen

**Branch**: `010-haex-ui` · **Spec**: [spec.md](spec.md)

## Summary

Zwei Schritte in zwei Repositories. Zuerst wird `@haex-space/ui` in `haextension` angepasst und als 0.5.0 veröffentlicht, danach stellt zvg-immo darauf um.

## Befunde

- **Eigene Farben gehen technisch schon.** Eine App überschreibt Tokens nach dem Import von `theme.css`, und die Design-Prüfung akzeptiert über `themeFile` eine eigene Datei. Verboten ist es nur in `DESIGN.md` und `README.md` der Schicht.
- **Host gegen App verhält sich schon wie beschlossen.** `bindHostTokens` setzt nur die gesendeten Tokens am `<html>`-Element; alles andere bleibt. Dafür ist kein Code nötig.
- **Fallstrick beim Überschreiben:** Ein `:root`-Wert einer App gilt auch im Dunkelmodus, weil er nach `.dark` der Schicht steht. Wer überschreibt, muss beide Blöcke setzen.
- **Feste englische Texte** in der Schicht (`Close` in Dialog und Sheet) verletzen FR-005.
- **Akkordeon fehlt** in der Schicht. Button-Varianten und -Größen stimmen überein.

## Technical Context

Nuxt 4, Tailwind 4, reka-ui. Schicht: `packages/haex-ui`, Tests mit `node --test` und Vitest, Veröffentlichung per Tag `ui-v*`. Andere Nutzer der Schicht (haex-vault, Extensions) dürfen sich nicht ändern.

## Reuse

- **Reused as it is**: `theme.css`, `bindHostTokens`, `check-design.js`, die `Shadcn*`-Komponenten; in zvg-immo `composables/useConfirm.ts`.
- **Extended**: `DESIGN.md` und `README.md` der Schicht (eigene Tokens); Dialog- und Sheet-Inhalt um `closeLabel` (Standard `Close`).
- **New**: `components/shadcn/accordion/` in der Schicht.

## UI Building Blocks

- **Reused as it is**: Badge, Button, Card, Checkbox, Input, Label, Popover, Progress, Select, Separator, Slider, Table, Tabs, Textarea der Schicht.
- **Extended**: Dialog, Sheet (`closeLabel`).
- **New**: Accordion (in der Schicht).

## Schritt A: haex-ui

1. `DESIGN.md`/`README.md`: Eine App darf Tokens überschreiben und eigene definieren, in einer Theme-Datei, hell und dunkel. Komponenten und Regeln bleiben gleich; feste Farben außerhalb der Theme-Datei bleiben verboten. Die Regel „Extensions sehen gleich aus“ wird zur Vorgabe, von der eine App bewusst abweichen darf.
2. Test: Eine eigene Theme-Datei mit eigenem Token besteht die Design-Prüfung.
3. `closeLabel` und Accordion, mit Tests.
4. Version 0.5.0; PR; nach dem Merge Tag `ui-v0.5.0` (veröffentlicht auf npm, nur mit Freigabe).

## Schritt B: zvg-immo

1. Schicht einbinden (`extends`). `assets/css/tailwind.css` importiert `theme.css` und überschreibt die Farben in `:root` und `.dark` mit den heutigen Werten.
2. Tokens zuordnen: `accent` → `hover`; `secondary` behält den heutigen neutralen Wert; `tertiary`, `hover`, `error` ergänzen. Alle `bg-accent`- und `bg-secondary`-Stellen (rund 40) prüfen.
3. Komponenten einzeln ersetzen (`Button` → `ShadcnButton` usw.), danach die eigene Kopie in `components/ui/` löschen.
4. Rohe Buttons, Selects und das Textfeld auf die Schicht umstellen.
5. Icons von `lucide-vue-next` auf `@lucide/vue` (33 Dateien), damit nur ein Icon-Paket bleibt.
6. `DESIGN.md`: `Extends` setzen, Doppeltes streichen, Ausnahmen zusätzlich in `design-check.config.json`; `check:design` in die CI aufnehmen.
7. Sichtprüfung aller Seiten, hell und dunkel, 360 px und breit, mit lokaler Datenbank und Admin-Login.

## Sichtbare Folgen

- Abstände werden rund 10 % größer (`--spacing` 0.275rem).
- Unterhalb von `md` werden Schrift, Buttons, Felder und Menüeinträge größer.
- Die nativen Auswahlfelder im Header werden zu eigenen Listen.

## Constitution Check

Je Repository Worktree und PR; `DESIGN.md`-Änderungen in beiden brauchen menschlichen Merge; Veröffentlichung und Merges nur mit Freigabe. Neue Komponente ist vorab über die Befunde geprüft. Keine Verstöße.
