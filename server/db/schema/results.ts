import { boolean, foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'
import { auctions } from './core'

// Outcome of an ended auction. Kept apart from the versioned auction_details so
// no later crawl or extraction overwrites it. outcome NULL = still open.
export const auctionResults = pgTable('auction_results', {
  platform: text('platform').notNull(),
  externalId: text('external_id').notNull(),
  outcome: text('outcome'),
  price: numeric('price'),
  currency: text('currency'),
  rental: boolean('rental').notNull().default(false),
  inclExtras: boolean('incl_extras').notNull().default(false),
  attempts: integer('attempts').notNull().default(0),
  // Failed fetches in a row; they cost no attempt.
  failures: integer('failures').notNull().default(0),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
  nextCheckAt: timestamp('next_check_at', { withTimezone: true }),
  // The shown outcome may still change; next_check_at says when to look again.
  provisional: boolean('provisional').notNull().default(false),
}, (table) => [
  primaryKey({ columns: [table.platform, table.externalId] }),
  index('idx_auction_results_due').on(table.nextCheckAt),
  foreignKey({
    name: 'fk_auction_results_auction',
    columns: [table.platform, table.externalId],
    foreignColumns: [auctions.platform, auctions.externalId],
  }).onDelete('cascade'),
]).enableRLS()
