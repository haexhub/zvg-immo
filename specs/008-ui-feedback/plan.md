# Implementation Plan: Zustandsfarben, Löschbestätigung und Löschbuttons vereinheitlichen

**Branch**: `008-ui-feedback` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

## Summary

Zwei Farbtokens, ein Bestätigungsdialog auf Basis des vorhandenen `reka-ui`,
vier geänderte Aufrufer und vier Buttons auf `destructive`. Keine Server- oder
Datenänderung, keine neue Abhängigkeit.

## Technical Context

**Language/Version**: TypeScript, Vue 3 / Nuxt 4, Tailwind 4
**Primary Dependencies**: `reka-ui` (`AlertDialog*`), shadcn-vue-Komponenten in `components/ui/`
**Storage**: N/A
**Testing**: Vitest (Umgebung `node`, keine Komponententests im Projekt); Lint, Typecheck
**Constraints**: Produktionsdateien höchstens 500 Zeilen (`pages/admin/auktion/[platform]/[id].vue` hat 482)

## Constitution Check

- Autorschaft im Worktree, Auslieferung per PR: erfüllt.
- Vor neuen benannten Artefakten Graph und Code abgefragt (Abschnitt Reuse): erfüllt.
- UI nur aus den Bausteinen in `DESIGN.md`; fehlender Baustein wird dort ergänzt: erfüllt (Abschnitt UI Building Blocks).
- `DESIGN.md` steuert Agents: Änderung darin braucht menschliches Review und Merge.
- `.specify/memory/constitution.md` ist die leere Vorlage und setzt keine Gates.

## Reuse

**Reused as it is**

- Button, Variante `destructive`: `components/ui/button/index.ts:13`
- Fehleranzeige der Settings: `useSettingsAction`, `normalizeSettingsError` (Aufrufer unverändert)
- Dialog-Verhalten (Fokusfalle, Escape, `role="alertdialog"`): `reka-ui` `AlertDialog*`

**Extended**

- `assets/css/tailwind.css`: Tokens `--success`, `--warning` (hell und dunkel)

**New**

- `composables/useConfirm.ts`: offene Rückfrage und ihre Antwort als Promise. Kein vorhandenes Composable hält eine Rückfrage; die vier Stellen nutzen `window.confirm`.
- `components/ui/confirm-dialog/ConfirmDialog.vue` + `index.ts`: die eine Darstellung dazu.

## UI Building Blocks

**Reused as it is**

- Button (`components/ui/button`): `destructive` für Löschen, `outline` für Abbrechen, `default` für den Popup-Link (`as-child`)

**Extended**

- Farbtokens in `assets/css/tailwind.css` um `success` und `warning`

**New**

- Confirmation dialog (`components/ui/confirm-dialog`): `Sheet` ist ein Seitenpanel ohne `alertdialog`-Rolle und deckt das nicht ab. `DESIGN.md` führt die Zeile schon; der Pfad "to be added" wird ersetzt.

**Feedback**: Fehler beim Löschen erscheinen weiter inline; Ladezustände bleiben.

## Project Structure

```text
assets/css/tailwind.css                      Tokens
composables/useConfirm.ts (+ .test.ts)       neu
components/ui/confirm-dialog/                neu
app.vue                                      Dialog einmal einhängen
components/settings/*.vue, components/Auction/*.vue,
components/LawyerContact.vue, pages/*.vue    Farbklassen, Aufrufer, Buttons
components/Auction/Map.client.vue, components/LotPopover.vue   Popup-Fläche
i18n/locales/{de,en}.json                    Dialogtexte
DESIGN.md                                    Logo-Ausnahme, Rückfrage nur bei Datenverlust, Dialogpfad
```

## Complexity Tracking

Keine Verstöße.
