# Implementation Plan: UI an DESIGN.md angleichen, Teil 2

**Branch**: `009-ui-consistency` · **Spec**: [spec.md](spec.md)

## Summary

Nur Markup und Klassen. Kein neuer Baustein, keine neue Abhängigkeit.

## Technical Context

Vue 3 / Nuxt 4, Tailwind 4. Vitest ohne Komponententests; Lint, Typecheck, Build, Sichtprüfung in Chromium. Höchstens 500 Zeilen je Datei.

## Reuse

- **Reused as it is**: Tokens `muted`, `border`, `destructive`, `destructive-foreground`.
- **Extended**: nichts.
- **New**: nichts.

## UI Building Blocks

- **Reused as it is**: die vorhandenen Komponenten in `components/ui/`.
- **Extended**: nichts.
- **New**: nichts.

## Entscheidungen

- **Fehlermeldungen**: `role="alert"` am Element, das den Text trägt.
- **Raster**: Login-Karten `max-w-sm`; `xl:`/`lg:`-Raster auf `md:`; `h2` auf `text-lg`, kleine Zwischentitel auf `text-sm font-semibold`.
- **Rohe Formularelemente**: bleiben bis zum Wechsel auf `@haex-space/ui`, damit sie nicht zweimal umgebaut werden.

## Constitution Check

Worktree und PR; kein neues benanntes Artefakt; `DESIGN.md`-Änderung braucht menschlichen Merge. Keine Verstöße.
