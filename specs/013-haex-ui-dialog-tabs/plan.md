# Plan

## UI Building Blocks

- **Reused as it is**: `ShadcnAlertDialog*`, `ShadcnTabs*`, `ShadcnButton`, `ShadcnBadge` aus `@haex-space/ui`; Bestätigungsdialog `components/ConfirmDialog.vue`.
- **Extended**: keine.
- **New**: keine.

## Reuse

- **Reused as it is**: `composables/useConfirm.ts` (`askConfirmation`, `answerConfirm`, `pendingConfirm`).
- **Extended**: keine.
- **New**: keine.

## Änderungen

`components/ConfirmDialog.vue` und `components/Auction/LeisureTourismProfiles.vue`; die eigene Pfeiltasten-Logik entfällt, das übernimmt der Baustein.
