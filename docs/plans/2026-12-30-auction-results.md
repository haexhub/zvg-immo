# Auction Results Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Show for ended auctions the price they went for, or that nobody bid, starting with Lithuania and Latvia.

**Architecture:** Crawlers gain an optional `fetchResult`; a scheduled `results` task stores outcomes in a new `auction_results` table; the detail API and page read it. Design: `docs/plans/2026-12-30-auction-results-design.md`.

**Tech Stack:** Nuxt/Nitro, TypeScript, Drizzle, Postgres, cheerio, vitest.

**Scope:** this plan is phase 1. The survey of the other platforms and their parsers get their own plan.

**Rules:** work in `.worktrees/auction-results`; production files stay <= 500 lines; after code changes run `graphify update .`. Test commands: `pnpm vitest run <file>`, finally `pnpm test && pnpm typecheck && pnpm lint`.

---

### Task 1: Fixtures and the Latvian "-" question

**Files:** Create `server/crawlers/lt/fixtures/result-{sold,no-bid,bid-not-sold,open}.html`, `server/crawlers/lv/fixtures/result-{awarded,dash,cancelled,open}.html`

1. Fetch one public lot page per case (LT lists: `auctions.do?...&stateType=IVYKUSIOS|NEIVYKUSIOS`; LV: POST `announcement_filter_state_mask=8|16|2|1` to `/`, keep the `ci_session` cookie).
2. Cut each file down to the parsed block. **Remove owner names, personal codes, bailiff contacts** (LT pages list owners).
3. LV: compare lots showing `-` across list states "Izsole notikusi", "Izsole nav notikusi" and "pārtraukta". Note which text on the detail page (banner above the lot, e.g. "Izsole noslēgusies …!") tells them apart. Only map `-` to `no_bid` if the page itself proves it; otherwise it stays `pending`. Record the finding in the design doc.
4. Commit `test(results): add LT and LV result page fixtures`.

### Task 2: Result types and table

**Files:** Create `types/auction-result.ts`, `server/db/schema/results.ts`; Modify `server/db/schema/index.ts` (add `export * from './results'`); generated `server/db/migrations/0040_*.sql`.

```ts
// types/auction-result.ts
export type AuctionOutcome = 'sold' | 'awarded' | 'bid_not_sold' | 'no_bid' | 'cancelled' | 'unknown'

export type FetchedResult =
  | { state: 'pending' }
  | { state: 'final'; outcome: Exclude<AuctionOutcome, 'unknown'>; price: number | null; currency: string }

export interface AuctionResult {
  outcome: AuctionOutcome
  price: number | null
  currency: string | null
  checkedAt: string
}
```

```ts
// server/db/schema/results.ts
import { foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'
import { auctions } from './core'

// Outcome of an ended auction. Kept apart from the versioned auction_details so
// no later crawl or extraction overwrites it. outcome NULL = still open.
export const auctionResults = pgTable('auction_results', {
  platform: text('platform').notNull(),
  externalId: text('external_id').notNull(),
  outcome: text('outcome'),
  price: numeric('price'),
  currency: text('currency'),
  attempts: integer('attempts').notNull().default(0),
  failures: integer('failures').notNull().default(0),
  inclExtras: boolean('incl_extras').notNull().default(false),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
  nextCheckAt: timestamp('next_check_at', { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.platform, table.externalId] }),
  index('idx_auction_results_due').on(table.nextCheckAt),
  foreignKey({
    name: 'fk_auction_results_auction',
    columns: [table.platform, table.externalId],
    foreignColumns: [auctions.platform, auctions.externalId],
  }).onDelete('cascade'),
]).enableRLS()
```

1. `pnpm db:generate`; expect one new migration that only creates `auction_results`.
2. `pnpm vitest run server/db` passes. Commit `feat(results): add auction_results table`.

### Task 3: Lithuanian parser

**Files:** Create `server/crawlers/lt/result.ts`, `result.test.ts`; Modify `server/crawlers/lt/index.ts` (add `fetchResult`), `server/crawlers/types.ts`.

In `types.ts`, inside `PlatformCrawler`:

```ts
  /** Outcome of an ended auction, read from its stored detail page. */
  fetchResult?(ref: { externalId: string; detailUrl: string }): Promise<FetchedResult>
  /** Why this source can never tell an outcome. Set instead of fetchResult. */
  resultsUnavailable?: string
```

Test first (one case per fixture):

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseLtResult } from './result'

const page = (name: string) => readFileSync(new URL(`./fixtures/result-${name}.html`, import.meta.url), 'utf8')

describe('parseLtResult', () => {
  it('reads the sale price', () => {
    expect(parseLtResult(page('sold'))).toEqual({ state: 'final', outcome: 'sold', price: 2340, currency: 'EUR' })
  })
  it('treats a highest offer of 0 as no bid', () => {
    expect(parseLtResult(page('no-bid'))).toEqual({ state: 'final', outcome: 'no_bid', price: null, currency: 'EUR' })
  })
  it('keeps the offer of an unsuccessful auction', () => {
    expect(parseLtResult(page('bid-not-sold'))).toMatchObject({ outcome: 'bid_not_sold', price: 3385 })
  })
  it('stays open while the auction has no final status', () => {
    expect(parseLtResult(page('open'))).toEqual({ state: 'pending' })
  })
  it('never reads a missing price as no bid', () => {
    expect(parseLtResult('<ul><li><span class="left">Būsena:</span><span class="right"><span>Neįvykęs</span></span></li></ul>'))
      .toEqual({ state: 'pending' })
  })
})
```

Run it (fails: module missing), then:

```ts
import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { UA } from './constants'
import { clean, parseLtPrice } from './text'

export function parseLtResult(html: string): FetchedResult {
  const $ = load(html)
  const value = (label: string) => $('li > span.left')
    .filter((_, el) => clean($(el).text()).startsWith(label)).first().siblings('.right')
  const status = clean(value('Būsena').children().first().text())
  const amount = (label: string) => {
    const text = clean(value(label).text())
    return /^0(\s*Eur)?$/.test(text) ? 0 : parseLtPrice(text)
  }
  const final = (outcome: 'sold' | 'bid_not_sold' | 'no_bid' | 'cancelled', price: number | null) =>
    ({ state: 'final', outcome, price, currency: 'EUR' }) as const

  if (/^Atšauk/.test(status)) return final('cancelled', null)
  if (/^Įvyk/.test(status)) {
    const price = amount('Kaina už kurią parduotas turtas')
    return price ? final('sold', price) : { state: 'pending' }
  }
  if (/^Neįvyk/.test(status)) {
    const offer = amount('Didžiausia pasiūlyta kaina')
    if (offer === 0) return final('no_bid', null)
    return offer ? final('bid_not_sold', offer) : { state: 'pending' }
  }
  return { state: 'pending' }
}

export async function fetchResult({ detailUrl }: { detailUrl: string }): Promise<FetchedResult> {
  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'lt,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`eaukcionai.lt result: HTTP ${res.status}`)
  return parseLtResult(await res.text())
}
```

Check `parseLtPrice('2 340 Eur') === 2340` and that `www.eaukcionai.lt` is in `HOST_LIMITS` (`server/utils/host-limiter.ts`); add it if not. Test passes. Commit `feat(results): read Lithuanian auction outcomes`.

### Task 4: Latvian parser

**Files:** Create `server/crawlers/lv/result.ts`, `result.test.ts`; Modify `server/crawlers/lv/index.ts`.

Same test shape: `awarded` fixture gives `{ outcome: 'awarded', price: 10800 }`; `open` gives `pending`; `dash` and `cancelled` give what Task 1 proved. A page without the "Nosolītā cena" row gives `pending`.

```ts
export function parseLvResult(html: string): FetchedResult {
  const $ = load(html)
  const row = $('.info-row').filter((_, el) => $(el).find('.info-parameter').text().includes('Nosolītā cena')).first()
  const price = parseLvPrice(row.find('.info-value').text())
  if (price) return { state: 'final', outcome: 'awarded', price, currency: 'EUR' }
  // '-' or nothing: no_bid / cancelled only on the page evidence found in Task 1.
  return { state: 'pending' }
}
```

`fetchResult` as in Task 3 with the LV headers. Ignore the price while the page shows no end banner (a running auction may already list a highest bid): add that case to the test using the `open` fixture. `izsoles.ta.gov.lv` must be in `HOST_LIMITS`. Commit `feat(results): read Latvian auction outcomes`.

### Task 5: The results task

**Files:** Create `server/utils/tasks/results-run.ts`, `results-run.test.ts`, `server/tasks/results.ts`; Modify `nuxt.config.ts` (`scheduledTasks`: `'45 */3 * * *': ['results']`).

Tests first, with a stubbed `getPool` as in `server/utils/tasks/geocode-run` tests: (a) pending result increments `attempts` and schedules +6h, +1d, +3d, +7d, +14d; (b) sixth pending stores `unknown` and `next_check_at` NULL; (c) a final result stores outcome, price, currency and `rental`; (d) a thrown fetch counts a failure but no attempt, waits 24 h, waits 30 days from the 14th failure in a row on, and the run continues; (e) abort signal stops the loop.

```ts
const RETRY_HOURS = [6, 24, 72, 168, 336]
export const RESULTS_PER_RUN = 200

export function nextStep(result: FetchedResult, attempts: number, now: Date) {
  if (result.state === 'final') {
    const { outcome, price, currency, rental } = result
    return { outcome, price, currency, rental, nextCheckAt: null }
  }
  const hours = RETRY_HOURS[attempts - 1]
  return hours === undefined
    ? { outcome: 'unknown', price: null, currency: null, rental: false, nextCheckAt: null }
    : { outcome: null, price: null, currency: null, rental: false, nextCheckAt: new Date(now.getTime() + hours * 3_600_000) }
}
```

Candidates, per platform that has `fetchResult` and whose country is enabled (so one large backlog cannot starve the others; `$2 = RESULTS_PER_RUN`):

```sql
SELECT a.external_id, fs.detail_url_upstream, COALESCE(r.attempts, 0) AS attempts
  FROM auctions a
  JOIN auction_fetch_state fs ON fs.platform = a.platform AND fs.external_id = a.external_id
  LEFT JOIN auction_results r ON r.platform = a.platform AND r.external_id = a.external_id
 WHERE a.platform = $1
   AND fs.detail_url_upstream IS NOT NULL
   AND a.auction_date_iso < now() - interval '1 day'
   AND (r.platform IS NULL OR r.next_check_at <= now())
 ORDER BY r.next_check_at ASC NULLS FIRST, a.auction_date_iso DESC
 LIMIT $2
```

(The one-day margin covers time zones and extended bidding.) Upsert per auction on `(platform, external_id)`, including `rental`, with `attempts + 1` and `checked_at = now()`.

The parsers also throw on a 200 page that is not a lot page (a removed lot). Catch per auction, `console.warn`, continue: increment `failures` and set `next_check_at` 24 h ahead, without an attempt. From the 14th failure in a row on, `next_check_at` is 30 days ahead and `outcome` stays NULL; a successful fetch resets `failures`. Skip the rest of a platform on `SourceRateLimitedError` without writing.

`server/tasks/results.ts` mirrors `server/tasks/geocode.ts`: `isAutomaticCrawlingEnabled()` gate, `runExclusiveTask('results', ...)`. Commit `feat(results): fetch outcomes of ended auctions on a schedule`.

### Task 6: API and detail page

**Files:** Create `server/utils/auction-result-read.ts`, `components/Auction/ResultCard.vue`, `lib/auction-result.ts`, `lib/auction-result.test.ts`; Modify `server/api/auction/[platform]/[id].get.ts` (+ test), `pages/objekt/[platform]/[id].vue`, `i18n/locales/{de,en}.json`.

1. `readAuctionResult(platform, id): Promise<AuctionResult | null>`: rows with `outcome IS NOT NULL`, including `rental`; `price` is `numeric`, so convert it with `Number`; no pool -> null.
2. API: add `result: AuctionResult | null` to `AuctionDetail`, read inside the existing `Promise.all` with the same `.catch` + warn pattern. API test: stored result is returned; read failure still answers 200.
3. `lib/auction-result.ts`: `resultLabelKey(outcome) => \`objektDetail.result.${outcome}\``, `surchargePercent(price, startingBid, rental)` (null unless both > 0, and null for rentals: the Latvian rent price can include PVN or NĪN, the start price does not); `resultLabelKey` takes `rental` too; test both.
4. `ResultCard.vue` (props: `result`, `startingBid`, `detailUrl`): `DetailSectionCard` with label, amount via `formatNative` from `useAuctionDetailFormatters`, surcharge, check date, source link through `safeHref`. Place it above `AuctionDetailSummaryCard` in the page's `aside` when `a.result` is set (wrap both in a `div.space-y-6` that keeps `summaryEl`).
5. Texts (de / en): title "Ergebnis"/"Result"; sold "Verkauft"/"Sold"; awarded "Zuschlag"/"Winning bid"; bid_not_sold "Höchstgebot, nicht verkauft"/"Highest bid, not sold"; no_bid "Niemand hat geboten"/"No bids"; cancelled "Auktion abgebrochen"/"Auction cancelled"; unknown "Ergebnis nicht veröffentlicht"/"Result not published". With `rental`: awarded "Zuschlag (Miete)"/"Winning bid (rent)", bid_not_sold "Höchstes Mietgebot, nicht vergeben"/"Highest rent bid, not awarded"; the other outcomes keep their text.
6. Verify in the running app (`pnpm dev`) with a seeded row. Commit `feat(results): show the outcome on the auction page`.

### Task 7: Make the rule stick

**Files:** Create `server/crawlers/result-coverage.test.ts`; Modify `CLAUDE.md`.

```ts
import { describe, expect, it } from 'vitest'
import { platforms } from './registry'

/** Not yet surveyed. Entries are only ever removed. */
const UNCHECKED = new Set<string>([/* every platform id except lt-eaukcionai and lv-eizsoles, spelled out */])

describe('auction result coverage', () => {
  it.each(platforms.map((p) => [p.id, p] as const))('%s reads results or says why not', (id, p) => {
    const covered = Boolean(p.fetchResult || p.resultsUnavailable)
    expect(covered).toBe(!UNCHECKED.has(id))
  })
})
```

Add to `CLAUDE.md`:

```markdown
## Auktionsergebnisse

Jede versteigerte Auktion zeigt am Ende den erzielten Preis oder „kein Bieter“. Jeder Crawler
hat `fetchResult` oder begründet mit `resultsUnavailable`, warum die Quelle nichts hergibt
(Test `result-coverage.test.ts`). `no_bid` nur mit Beleg der Quelle, nie aus einem leeren Feld.
Der Task `results` (`server/utils/tasks/results-run.ts`) speichert in `auction_results`.
```

Run `pnpm test && pnpm typecheck && pnpm lint`, `graphify update .`. Commit `docs: require auction results from every crawler`.

### Task 8: Deliver

Push, open the PR. It changes `CLAUDE.md`, so tell the user what the new rule makes agents do and get an explicit go-ahead for this PR before merging. After deploy, check the `results` log and a few LT/LV pages.
