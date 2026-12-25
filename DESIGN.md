# DESIGN.md: how zvg-immo looks and behaves

<!--
  Rules for this document:
  - It names tokens, components and layouts. It repeats no value: a colour,
    a length or a duration lives in the code and is referred to by its name.
  - Every component and layout carries the path where it lives.
  - [OPEN: …] marks a rule the operator has not decided yet. The text next to
    it says what the code does today; that is an observation, not a rule.
-->

**Extends**: none. The components in `components/ui/` are shadcn-vue sources copied into this repository.

## 1. Character

A search for foreclosure auctions across Europe: list, map and detail pages for the public, plus an admin area under `/settings`. The surface is neutral; colour marks the primary action, an error or a cancelled auction.
[OPEN: Does this describe the intended character?]

## 2. Colour and tokens

**Values live in**: `assets/css/tailwind.css` (light in `:root`, dark in `.dark`)

| Token / role | Use |
| ------------ | --- |
| `background`, `foreground` | page surface and its text |
| `card`, `popover` (each with `-foreground`) | raised surfaces and floating panels |
| `primary` | the main action of a view, and highlighted icons |
| `secondary`, `accent` | quieter actions and hover surfaces |
| `muted`, `muted-foreground` | skeletons, hints and secondary text |
| `destructive` | errors, cancelled auctions, deleting |
| `border`, `input`, `ring` | outlines, field borders, focus ring |
| `chart-1` … `chart-5` | data series only; unused so far |
| `sidebar-*` | shadcn defaults, unused so far |

- **Success and warning have no token.** Success uses emerald or green palette classes (`pages/login.vue`, most cards in `components/settings/`), warnings use amber (`components/settings/SettingsOperationsCard.vue`, `components/Auction/DetailLocationSection.vue`). [OPEN: Add `success` and `warning` tokens and replace the palette classes?]
- The favourite heart is a red palette class (`components/Auction/Card.vue`, `pages/objekt/[platform]/[id].vue`). [OPEN: Own token, `destructive`, or an exception?]
- Map layers and legends use literal colours that must match the map drawing. [OPEN: Confirm as an exception?]
- Palette classes also appear outside maps, without a token (`components/LotPopover.vue`, `components/Auction/DetailOverviewSections.vue`, `components/Auction/LeisureTourismProfiles.vue`). [OPEN: Replace them with tokens, or name exceptions?]

## 3. Typography

System UI font, set in `assets/css/tailwind.css`. Body and form text use `text-sm`, hints and metadata `text-xs`, both with `text-muted-foreground` when secondary. The sections of the auction detail page are an exception: `.detail-section-card` in `assets/css/tailwind.css` sets their text sizes and a stronger secondary colour.
[OPEN: Which heading sizes are the rule for page, section and card titles?]

## 4. Components

**Shared components live in**: `components/ui/`

| Component | Use it for | Variants | States and behaviour | Path |
| --------- | ---------- | -------- | -------------------- | ---- |
| Button | actions, and links that look like one | default, destructive, outline, secondary, ghost, link; several sizes including icon sizes | hover, focus ring, disabled; while pending the caller disables it and shows `Loader2` | `components/ui/button` |
| Badge | short status labels | default, secondary, destructive, outline | none | `components/ui/badge` |
| Card | a titled block | none | none | `components/ui/card` |
| Input, Textarea, Label | text fields with their label | none | focus, disabled, invalid | `components/ui/input`, `components/ui/textarea`, `components/ui/label` |
| Select, Checkbox, Slider | choosing a value | none | focus, disabled | `components/ui/select`, `components/ui/checkbox`, `components/ui/slider` |
| Popover, Sheet | floating panel, side panel | none | closes on Escape and outside click | `components/ui/popover`, `components/ui/sheet` |
| Tabs, Accordion | switching or folding content | none | keyboard operable | `components/ui/tabs`, `components/ui/accordion` |
| Table, Progress, Separator | data rows, progress, dividing line | none | none | `components/ui/table`, `components/ui/progress`, `components/ui/separator` |
| DetailSectionCard | a section of the auction detail page | none | none | `components/DetailSectionCard.vue` |
| TranslationPendingBadge | text whose translation is still running | none | none | `components/TranslationPendingBadge.vue` |

Raw `<button>`, `<select>`, `<textarea>` and `<input>` elements still exist outside `components/ui/`:

- buttons in the search bar segments and popovers, map legends and controls, `components/Auction/Card.vue`, `components/Auction/PhotoGallery.vue`, `components/Auction/LeisureTourismProfiles.vue`, `components/AuthStatus.vue`, `pages/objekt/[platform]/[id].vue` and some settings cards;
- selects in `components/CurrencySwitcher.vue`, `components/LocaleSwitcher.vue`, `components/ThemeSwitcher.vue`;
- radio and checkbox inputs in `components/Auction/DetailMap.client.vue`;
- a textarea in `components/settings/SettingsMessageDetails.vue`.

[OPEN: Which of these are to be replaced by shared components, and which stay as exceptions?]

**A missing building block is added to the shared components and to this table first, then used.** It is not built locally in a page.

## 5. Layouts

| Layout | Use it for | Regions | Path |
| ------ | ---------- | ------- | ---- |
| default | detail, account, auth and admin pages | `SiteHeader`, content | `layouts/default.vue` |
| landing | the start page | `SiteHeader` with the search bar, content | `layouts/landing.vue` |
| search | the search page | `SiteHeader` with search bar and filters, content | `layouts/search.vue` |

A page uses one of these layouts and defines no outer structure of its own.
[OPEN: Which maximum content widths and breakpoints are the rule?]

## 6. Interaction and feedback

- **Success**: shown inline next to the action; there is no toast component.
- **Error of an action**: inline text in `destructive`, close to the action. `pages/search.vue` uses a bordered banner, a failed page or map shows a centred text (`components/Auction/MapPane.vue`). [OPEN: When inline text, when a banner?]
- **Announcing errors**: some errors carry `role="alert"` (`components/Auction/ListPane.vue`, `pages/index.vue`, `pages/account.vue`, `pages/search.vue`, `pages/objekt/[platform]/[id].vue`), most do not (`pages/login.vue`, `pages/signup.vue`, `components/settings/`). [OPEN: Make `role="alert"` the rule for every error?]
- **Wrong input**: text below the form or field. [OPEN: Validate while typing or on submit?]
- **Loading and empty**: `Loader2` spinning for an action, `animate-pulse` placeholders for the result list (`components/Auction/ListPane.vue`), a centred muted text for an empty list.
- **Destructive action**: confirmed with `window.confirm` (`components/settings/ArchiveBrowser.vue`, `SettingsLawyersCard.vue`, `SettingsLlmProfilesCard.vue`, `pages/admin/auktion/[platform]/[id].vue`). [OPEN: Keep the browser dialog or add a shared dialog?]
- **Delete buttons** look different: variant `destructive` (`ArchiveBrowser.vue`, `pages/admin/auktion/[platform]/[id].vue`), or neutral turning red on hover (`SettingsLlmProfilesCard.vue`, `SettingsLlmAssignmentsCard.vue`, `SettingsLawyersCard.vue`, `pages/account.vue`). [OPEN: Which one is the rule?]
- **Keyboard and focus**: shared components show the `ring` token on keyboard focus.

## 7. Do and don't

- Do: take every visible text from `i18n/locales/`, in German and English.
- Do: check a new view in light and dark mode.
- Don't: add a colour, component or outer page structure that this document does not name.

## 8. Exceptions

None decided yet; candidates are marked `[OPEN: …]` above.

## 9. Checks

None yet. The rule that most needs one is the ban on raw form elements and palette classes outside `components/ui/`.
