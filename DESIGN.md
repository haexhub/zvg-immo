# DESIGN.md: how zvg-immo looks and behaves

<!--
  Rules for this document:
  - It names tokens, components and layouts. It repeats no value: a colour,
    a length or a duration lives in the code and is referred to by its name.
  - Every component and layout carries the path where it lives.
  - A rule here is decided. Where the code does not follow it yet, the code
    is wrong, not the rule.
-->

**Extends**: `node_modules/@haex-space/ui/DESIGN.md`, the shared layer `@haex-space/ui` (source: `packages/haex-ui` in the haextension repository). zvg-immo is an app outside haex-vault and has its own colours. This document records only what it adds or does differently.

## 1. Character

A search for foreclosure auctions across Europe: list, map and detail pages for the public, plus an admin area under `/settings`. The surface is neutral; colour marks the primary action, a state (success, warning, error) or a cancelled auction.

## 2. Colour and tokens

**Values live in**: `assets/css/tailwind.css`, the app's theme file, imported after the layer's (light in `:root`, dark in `.dark`). Spacing and the compact mode below `md` come from the layer.

The roles of the layer apply. In this project:

| Token / role | Use |
| ------------ | --- |
| `primary` | also highlighted icons |
| `destructive` | errors, cancelled auctions, deleting |
| `info` | work in progress (added by this project) |
| `chart-1` … `chart-5` | data series only, in this order; charts read them through `composables/useChartColors.ts`, and a chart of states uses the state tokens |

- State colours are tokens: `success`, `warning`, `info`, `destructive`. No palette class stands in for them.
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

**Shared components live in**: `@haex-space/ui` (primitives, named `Shadcn*` and `Ui*`) and `components/` (built for this project).

How this project uses the layer's primitives:

- Button: while pending the caller disables it and shows `Loader2`.
- Switch: a setting that takes effect at once, in list rows too; a Checkbox stays for forms and for choosing several entries. It is disabled while saving and falls back when saving fails.
- Sheet: pass `close-label` with the translation of `common.close`.
- `haex-dense`: only for a small control on top of a picture or a map, or beside a heading (favourite heart, close button of the photo view, map controls).

| Component of this project | Use it for | States and behaviour | Path |
| ------------------------- | ---------- | -------------------- | ---- |
| Confirmation dialog | confirming a destructive action, or one that costs money or quota; default and destructive | closes on Escape, names what is lost or spent; the caller may set title and button label | `components/ConfirmDialog.vue`, asked through `composables/useConfirm.ts` |
| SettingsStatusBar | shares of done, in progress, open and failed; Progress shows a single value | shares are also given as text | `components/settings/SettingsStatusBar.vue` |
| SettingsEditPanel | editing one entry of a list in a side panel (Sheet); the list itself shows name, state and key data | saves and closes; asks before unsaved entries are lost; cannot be closed while saving; errors above the buttons | `components/settings/SettingsEditPanel.vue` |
| SettingsNav | navigation of the admin area, defined in `lib/settings-nav.ts` | marks the current page | `components/settings/SettingsNav.vue` |
| DetailSectionCard | a section of the auction detail page | none | `components/DetailSectionCard.vue` |
| AuctionCard | an auction in a rail or result list | `active` (ring), cancelled (dimmed); text rows of fixed height in a fixed order (street, place, price, type and date, areas), so they line up across cards; what only some auctions have comes last; slider arrows show on hover and keyboard focus, touch screens swipe | `components/Auction/Card.vue` |
| LandingCategoryRail | a titled row of cards on the start page, two to seven side by side | title links to the search when `to` is set; round buttons page from `sm` on | `components/landing/CategoryRail.vue` |
| SearchBar | location, properties and environment of a search in one pill | large, compact (see `useHeaderCompact`); slot `action` for the search button | `components/search/SearchBar.vue` |
| AuctionResultCard | what an ended auction went for, or that nobody bid | above the summary card; only once an outcome is stored | `components/Auction/ResultCard.vue` |
| AuctionDetailSummaryCard | price, date, court, calendar and files of an auction | stays in view beside the content from `xl` on, first card below that | `components/Auction/DetailSummaryCard.vue` |
| AuctionDetailMapLayerPanel | switches and legend of the detail map in one list, grouped by topic | beside the map from `md` on, in a bottom Sheet below that; a topic can be collapsed; uses tokens, it does not sit on the map | `components/Auction/DetailMapLayerPanel.vue` |
| TranslationPendingBadge | text whose translation is still running | none | `components/TranslationPendingBadge.vue` |

Raw `<button>`, `<select>`, `<textarea>` and `<input>` elements do not appear, except in map overlays (see Exceptions).

**A missing building block is added first, then used.** A general one goes into the layer, one only this project needs into `components/` and this table. It is not built locally in a page.

## 5. Layouts

| Layout | Use it for | Regions | Path |
| ------ | ---------- | ------- | ---- |
| default | detail, account and auth pages, and the admin view of an auction | `SiteHeader`, content | `layouts/default.vue` |
| landing | the start page | `SiteHeader` with the search bar, which moves into the brand row on scroll (stays below it on phones); rails of cards, at most `max-w-400` wide | `layouts/landing.vue` |
| search | the search page | `SiteHeader` with search bar and filters, content | `layouts/search.vue` |
| settings | every page under `/settings` | `SiteHeader`, navigation (a side panel on small screens), run indicator, content; shows the sign-in form without a session | `layouts/settings.vue` |

A page uses one of these layouts and defines no outer structure of its own.

The content of a page has one of three maximum widths:

| Width | Use it for |
| ----- | ---------- |
| `max-w-sm` | sign-in, sign-up and password forms |
| `max-w-3xl` | reading and account pages |
| `max-w-6xl` | data and admin pages |

Responsive changes happen at the `sm` and `md` breakpoints. The auction detail page adds `xl`, where the summary moves into a second column.

## 6. Interaction and feedback

- **Success**: shown inline next to the action, in `success`; there is no toast component.
- **Error of an action**: inline text in `destructive`, next to the action. A bordered banner only when the error concerns a whole list or page (`pages/search.vue`); a page or map that failed to load shows a centred text (`components/Auction/MapPane.vue`).
- **Announcing errors**: every error message carries `role="alert"`.
- **Wrong input**: reported on submit: the browser's own checks (`required`, `minlength`), then a message below the field or form. Nothing validates while typing or on leaving a field.
- **Loading and empty**: `Loader2` spinning for an action, `animate-pulse` placeholders for the result list (`components/Auction/ListPane.vue`), a centred muted text for an empty list. Sections of the auction detail page without content are named together in one line, not shown as empty cards.
- **Destructive action**: when data is lost, confirmed in the shared confirmation dialog, never with `window.confirm`. Removing something that can be added back at once (watchlist entry, model assignment) asks nothing.
- **Delete buttons**: always the `destructive` variant of Button, in list rows too.
- **Keyboard and focus**: buttons show the `ring` token on keyboard focus (destructive ones their own colour), fields and select triggers the `primary` token (the layer's choice).

## 7. Do and don't

- Do: take every visible text from `i18n/locales/`, in German and English.
- Do: check a new view in light and dark mode.
- Don't: add a colour, component or outer page structure that this document does not name.

## 8. Exceptions

| Place | What it may do differently | Why |
| ----- | -------------------------- | --- |
| Map drawing, layers, legends and controls (`components/Auction/Map.client.vue`, `DetailMap.client.vue`, `DetailMapMeasureControl.vue`, `MapBaseLayerToggle.vue`, `TourismLegend.vue`, `TourismVisitorLegend.vue`, `TourismVisitorScale.vue`, `composables/useDetailMapMeasureRemoveButton.ts`, `composables/useDetailMapDistanceMeasure.ts`, `lib/auction-map-*`, `lib/map*Icon.ts`, `lib/tourism-*-categories.ts`) | literal colours and raw form elements | colours must match the map drawing; controls sit on the map |
| Favourite heart (`components/Auction/Card.vue`, `pages/objekt/[platform]/[id].vue`) | a red palette class; on a photo a white outline with a dark fill | a recognised symbol, not a state; it must stay visible on any photo |
| Logo (`components/site/SiteHeader.vue`, `pages/index.vue`) and search button of the start page (`layouts/landing.vue`) | an amber palette class | the brand colour |
| Lot popover (`components/LotPopover.vue`) | literal colours for the slider arrows and dots | they sit on photos |
| Full-screen photo view (`components/Auction/PhotoGallery.vue`) | a dark backdrop and white controls, in both themes | photos are judged against a dark surface |
| Title of the auction detail page | a larger `CardTitle` | it is the subject of the page |
| "Location" section heading of the auction detail page (`components/Auction/DetailLocationSection.vue`) | `text-2xl` instead of the section step | it must rank above the card titles under it, which are larger on this page |
| Auction detail page | a content width of `max-w-7xl` | content and summary sit side by side |

## 9. Checks

`pnpm check:design` (also in CI) finds colour literals and palette classes outside the theme file; its exceptions in `design-check.config.json` follow the table above. The ban on raw form elements has no check yet.
