# DESIGN.md: how zvg-immo looks and behaves

<!--
  Rules for this document:
  - It names tokens, components and layouts. It repeats no value: a colour,
    a length or a duration lives in the code and is referred to by its name.
  - Every component and layout carries the path where it lives.
  - A rule here is decided. Where the code does not follow it yet, the code
    is wrong, not the rule.
-->

**Extends**: none. The components in `components/ui/` are shadcn-vue sources copied into this repository.

## 1. Character

A search for foreclosure auctions across Europe: list, map and detail pages for the public, plus an admin area under `/settings`. The surface is neutral; colour marks the primary action, a state (success, warning, error) or a cancelled auction.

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
| `success`, `warning` | outcome of an action, and states that need attention |
| `info` | work in progress |
| `chart-1` … `chart-5` | data series only; unused so far |
| `sidebar-*` | shadcn defaults, unused so far |

- State colours are tokens: `success`, `warning`, `info`, `destructive`. They are added to `assets/css/tailwind.css` with the first change that uses them; no palette class stands in for them.
- Literal colours and palette classes are allowed only as listed under Exceptions.

## 3. Typography

System UI font, set in `assets/css/tailwind.css`. Body and form text use `text-sm`, hints and metadata `text-xs`, both with `text-muted-foreground` when secondary. The sections of the auction detail page are an exception: `.detail-section-card` in `assets/css/tailwind.css` sets their text sizes and a stronger secondary colour.

Headings have three steps:

| Step | Use it for | Classes |
| ---- | ---------- | ------- |
| page title | the one `h1` of a page | `text-2xl font-bold` |
| section | `h2` inside a page | `text-lg font-semibold` |
| card or sub-block | a titled block | `CardTitle`, or `text-sm font-semibold` |

## 4. Components

**Shared components live in**: `components/ui/`

| Component | Use it for | Variants | States and behaviour | Path |
| --------- | ---------- | -------- | -------------------- | ---- |
| Button | actions, and links that look like one | default, destructive, outline, secondary, ghost, link; several sizes including icon sizes | hover, focus ring, disabled; while pending the caller disables it and shows `Loader2` | `components/ui/button` |
| Badge | short status labels | default, secondary, destructive, outline | none | `components/ui/badge` |
| Card | a titled block | none | none | `components/ui/card` |
| Input, Textarea, Label | text fields with their label | none | focus, disabled, invalid | `components/ui/input`, `components/ui/textarea`, `components/ui/label` |
| Select, Checkbox, Slider | choosing a value | none | focus, disabled | `components/ui/select`, `components/ui/checkbox`, `components/ui/slider` |
| Switch | a setting that takes effect at once, in list rows too; a Checkbox stays for forms and for choosing several entries | none | focus, disabled while saving, falls back when saving fails | `components/ui/switch` |
| Popover, Sheet | floating panel, side panel | none | closes on Escape and outside click | `components/ui/popover`, `components/ui/sheet` |
| Tabs, Accordion | switching or folding content | none | keyboard operable | `components/ui/tabs`, `components/ui/accordion` |
| Table, Progress, Separator | data rows, progress, dividing line | none | none | `components/ui/table`, `components/ui/progress`, `components/ui/separator` |
| Confirmation dialog | confirming a destructive action, or one that costs money or quota | default, destructive | closes on Escape, names what is lost or spent; the caller may set title and button label | `components/ui/confirm-dialog`, asked through `composables/useConfirm.ts` |
| SettingsStatusBar | shares of done, in progress, open and failed; Progress shows a single value | none | shares are also given as text | `components/settings/SettingsStatusBar.vue` |
| SettingsEditPanel | editing one entry of a list in a side panel (Sheet); the list itself shows name, state and key data | none | saves and closes; asks before unsaved entries are lost; cannot be closed while saving; errors above the buttons | `components/settings/SettingsEditPanel.vue` |
| SettingsNav | navigation of the admin area, defined in `lib/settings-nav.ts` | none | marks the current page | `components/settings/SettingsNav.vue` |
| DetailSectionCard | a section of the auction detail page | none | none | `components/DetailSectionCard.vue` |
| TranslationPendingBadge | text whose translation is still running | none | none | `components/TranslationPendingBadge.vue` |

Raw `<button>`, `<select>`, `<textarea>` and `<input>` elements do not appear outside `components/ui/`, except in map overlays (see Exceptions).

**A missing building block is added to the shared components and to this table first, then used.** It is not built locally in a page.

## 5. Layouts

| Layout | Use it for | Regions | Path |
| ------ | ---------- | ------- | ---- |
| default | detail, account and auth pages, and the admin view of an auction | `SiteHeader`, content | `layouts/default.vue` |
| landing | the start page | `SiteHeader` with the search bar, content | `layouts/landing.vue` |
| search | the search page | `SiteHeader` with search bar and filters, content | `layouts/search.vue` |
| settings | every page under `/settings` | `SiteHeader`, navigation (a side panel on small screens), run indicator, content; shows the sign-in form without a session | `layouts/settings.vue` |

A page uses one of these layouts and defines no outer structure of its own.

The content of a page has one of three maximum widths:

| Width | Use it for |
| ----- | ---------- |
| `max-w-sm` | sign-in, sign-up and password forms |
| `max-w-3xl` | reading and account pages |
| `max-w-6xl` | data and admin pages |

Responsive changes happen at the `sm` and `md` breakpoints.

## 6. Interaction and feedback

- **Success**: shown inline next to the action, in `success`; there is no toast component.
- **Error of an action**: inline text in `destructive`, next to the action. A bordered banner only when the error concerns a whole list or page (`pages/search.vue`); a page or map that failed to load shows a centred text (`components/Auction/MapPane.vue`).
- **Announcing errors**: every error message carries `role="alert"`.
- **Wrong input**: reported on submit: the browser's own checks (`required`, `minlength`), then a message below the field or form. Nothing validates while typing or on leaving a field.
- **Loading and empty**: `Loader2` spinning for an action, `animate-pulse` placeholders for the result list (`components/Auction/ListPane.vue`), a centred muted text for an empty list.
- **Destructive action**: when data is lost, confirmed in the shared confirmation dialog, never with `window.confirm`. Removing something that can be added back at once (watchlist entry, model assignment) asks nothing.
- **Delete buttons**: always the `destructive` variant of Button, in list rows too.
- **Keyboard and focus**: shared components show the `ring` token on keyboard focus.

## 7. Do and don't

- Do: take every visible text from `i18n/locales/`, in German and English.
- Do: check a new view in light and dark mode.
- Don't: add a colour, component or outer page structure that this document does not name.

## 8. Exceptions

| Place | What it may do differently | Why |
| ----- | -------------------------- | --- |
| Map drawing, layers, legends and controls (`components/Auction/Map.client.vue`, `DetailMap.client.vue`, `DetailMapLegend.vue`, `DetailMapMeasureControl.vue`, `MapBaseLayerToggle.vue`, `TourismLegend.vue`, `TourismVisitorLegend.vue`, `composables/useDetailMapMeasureRemoveButton.ts`) | literal colours and raw form elements | colours must match the map drawing; controls sit on the map |
| Favourite heart (`components/Auction/Card.vue`, `pages/objekt/[platform]/[id].vue`) | a red palette class | a recognised symbol, not a state |
| Logo (`components/site/SiteHeader.vue`, `pages/index.vue`) | an amber palette class | the brand colour |
| Full-screen photo view (`components/Auction/PhotoGallery.vue`) | a dark backdrop and white controls, in both themes | photos are judged against a dark surface |
| Title of the auction detail page | a larger `CardTitle` | it is the subject of the page |
| "Location" section heading of the auction detail page (`components/Auction/DetailLocationSection.vue`) | `text-2xl` instead of the section step | it must rank above the card titles under it, which are larger on this page |
| Auction detail page | a content width of `max-w-7xl` | map and sections sit side by side |

## 9. Checks

None yet. The rule that most needs one is the ban on raw form elements outside `components/ui/` and of palette classes, both apart from the places listed under Exceptions.
