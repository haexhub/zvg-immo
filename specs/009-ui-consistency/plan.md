# Implementation Plan: UI an DESIGN.md angleichen, Teil 2

**Branch**: `009-ui-consistency` · **Spec**: [spec.md](spec.md)

## Summary

Nur Markup und Klassen. Ein kleiner Zusatz an `Button`, sonst vorhandene Komponenten. Keine neue Abhängigkeit.

## Technical Context

Vue 3 / Nuxt 4, Tailwind 4, shadcn-vue. Vitest ohne Komponententests; Lint, Typecheck, Build, Sichtprüfung in Chromium. Höchstens 500 Zeilen je Datei.

## Reuse

- **Reused as it is**: `Button`, `Select*`, `Textarea` in `components/ui/`; Tokens `muted`, `border`, `destructive`.
- **Extended**: `components/ui/button/index.ts`: Variante `plain` (keine Farben) und Größe `none` (keine Höhe, kein Innenabstand).
- **New**: nichts.

## UI Building Blocks

- **Reused as it is**: Select (`components/ui/select`) für Sprache, Währung, Theme; Textarea (`components/ui/textarea`).
- **Extended**: Button um `plain` / `none`, für Elemente, die wie bisher aussehen sollen (Listenzeilen, Segmente, Sortierköpfe, Fotokacheln). `DESIGN.md` nennt beides.
- **New**: nichts.

## Entscheidungen

- **`plain` statt Umgestaltung**: Die Elemente behalten ihre Klassen; `Button` liefert Fokusring und Sperrzustand. Die Alternative, sie auf `ghost`/`outline` umzustellen, ändert das Aussehen.
- **Auswahlfelder**: Die drei nativen `<select>` werden zum gemeinsamen `Select`. Auf Mobilgeräten ersetzt dessen Liste den System-Auswahldialog.
- **Fehlermeldungen**: `role="alert"` am Element, das den Text trägt; kein neuer Baustein.
- **Raster**: Login-Karten `max-w-sm`; `xl:`/`lg:`-Raster auf `md:`; `h2` auf `text-lg`, kleine Zwischentitel auf `text-sm font-semibold`.

## Constitution Check

Worktree und PR; kein neues benanntes Artefakt; `DESIGN.md`-Änderung braucht menschlichen Merge. Keine Verstöße.
