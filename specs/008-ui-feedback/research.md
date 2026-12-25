# Research

## Dialog: eine Instanz mit Promise

- **Decision**: `useConfirm()` liefert `confirm(message): Promise<boolean>`; `ConfirmDialog` hängt einmal in `app.vue`.
- **Rationale**: Jeder Aufrufer ändert nur eine Zeile (`if (!await confirm(...)) return`). Der Zustand liegt modulweit und wird nur im Browser gesetzt.
- **Alternatives**: je Aufrufer ein `<ConfirmDialog v-model:open>`; viermal Zustand und Markup.
- **Ränder**: Eine zweite Anfrage beantwortet die erste mit "nein". Ein Routenwechsel bricht ab, sonst würde nach "Zurück" noch gelöscht. Die Auktionsversionen werden vor der Rückfrage festgehalten.

## Farben

- **Decision**: je ein Token `--success`, `--warning`; hell die 800er-, dunkel die 400er-Stufe von emerald bzw. amber (mit 700 läge Text auf getönten Flächen unter 4,5:1). Flächen und Ränder über Deckkraft (`bg-success/10`, `border-success/30`).
- **Rationale**: Ein Wert je Rolle und Modus genügt für Text, Fläche und Rand.
- **Alternatives**: eigene `-foreground`- und `-muted`-Tokens; heute von keiner Stelle gebraucht.

## Karten-Popup

- **Problem**: Die Popup-Fläche ist fest `bg-white`. Ein `primary`-Button ist im dunklen Modus fast weiß und wäre darauf unsichtbar.
- **Decision**: Fläche auf `bg-popover`, und die grauen und roten Klassen in `LotPopover.vue` auf `muted`, `border`, `destructive`.
- **Umfang**: Das zieht die festen Farben dieses einen Popups aus dem späteren Schritt vor.
- **Alternatives**: Button fest dunkel färben (verstößt gegen `DESIGN.md`); Button amber lassen (widerspricht der Entscheidung).
