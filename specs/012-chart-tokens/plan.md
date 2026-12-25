# Implementation Plan: Diagramme auf Farb-Tokens

Canvas-Zeichnungen brauchen Farbwerte, keine Klassen: `useChartColors` liest die Tokens vom `<html>`-Element und liest neu, sobald sich dessen Klasse ändert.

## UI Building Blocks

- **Reused as it is**: die drei Diagramm-Komponenten; Tokens `success`, `info`, `warning`, `destructive`, `border`, `muted-foreground`, `popover`.
- **Extended**: Tokens `chart-1` … `chart-5` in `assets/css/tailwind.css` erhalten die geprüfte Datenpalette (bisher ungenutzte shadcn-Werte).
- **New**: keine UI-Komponente.

## Reuse

- **Reused as it is**: `useThemePreference` setzt die Klasse; `useMutationObserver` aus `@vueuse/core`.
- **Extended**: keine.
- **New**: `composables/useChartColors.ts` (keine vorhandene Stelle liest Tokens zur Laufzeit), mit Test `composables/useChartColors.test.ts`.
