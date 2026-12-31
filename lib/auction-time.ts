// Auction dates are the wall clock at the place of the auction, stored as if it
// were UTC: "10:00" in Sofia is 10:00Z. Nearly every portal states them that
// way, without an offset. Format them in UTC, and go through auctionInstant()
// wherever a real point in time is needed. A value without a time is midnight.

/** Zone of each country's portals. The us listings do not say which zone they
 *  mean, so that country has none here. */
export const AUCTION_TIME_ZONES: Readonly<Record<string, string>> = {
  at: 'Europe/Vienna', ba: 'Europe/Sarajevo', be: 'Europe/Brussels', bg: 'Europe/Sofia', ca: 'America/Toronto',
  cz: 'Europe/Prague', de: 'Europe/Berlin', dk: 'Europe/Copenhagen', ee: 'Europe/Tallinn', es: 'Europe/Madrid',
  fi: 'Europe/Helsinki', fr: 'Europe/Paris', gb: 'Europe/London', gr: 'Europe/Athens', hr: 'Europe/Zagreb', hu: 'Europe/Budapest',
  is: 'Atlantic/Reykjavik', it: 'Europe/Rome', lt: 'Europe/Vilnius', lv: 'Europe/Riga', pl: 'Europe/Warsaw',
  pt: 'Europe/Lisbon', ro: 'Europe/Bucharest', se: 'Europe/Stockholm', si: 'Europe/Ljubljana', sk: 'Europe/Bratislava',
}

const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i

/** The clock reading of an instant in a zone, as milliseconds "as if UTC". */
function wallClockMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
}

/** For portals that publish a true instant ("2026-09-17T06:00:00Z"): the wall
 *  clock there ("2026-09-17T09:00:00"). A value without an offset already is one. */
export function toAuctionWallClock(iso: string | null | undefined, country: string): string | null {
  if (!iso) return null
  const instant = Date.parse(iso)
  const timeZone = AUCTION_TIME_ZONES[country]
  if (!HAS_OFFSET.test(iso) || Number.isNaN(instant) || !timeZone) return iso
  return new Date(wallClockMs(instant, timeZone)).toISOString().slice(0, 19)
}

/** The point in time a stored wall clock stands for; null when the zone is unknown. */
export function auctionInstant(storedIso: string, country: string): Date | null {
  const wall = Date.parse(storedIso)
  const timeZone = AUCTION_TIME_ZONES[country]
  if (Number.isNaN(wall) || !timeZone) return null
  // The offset is looked up twice because the first guess can lie on the other
  // side of a clock change.
  const guess = wall - (wallClockMs(wall, timeZone) - wall)
  return new Date(wall - (wallClockMs(guess, timeZone) - guess))
}

export function isDateOnly(storedIso: string): boolean {
  return new Date(storedIso).getTime() % 86_400_000 === 0
}

export function formatAuctionDate(
  storedIso: string | null | undefined,
  fallback: string | null | undefined,
  locale: string,
  style: 'long' | 'short' = 'long',
): string {
  if (!storedIso) return fallback ?? '–'
  const date = new Date(storedIso)
  if (Number.isNaN(date.getTime())) return fallback ?? storedIso
  return date.toLocaleString(locale, {
    timeZone: 'UTC',
    weekday: style, day: '2-digit', month: style, ...(style === 'long' ? { year: 'numeric' } : {}),
    ...(isDateOnly(storedIso) ? {} : { hour: '2-digit', minute: '2-digit' }),
  })
}

/** The day alone, for places too narrow for the full date. */
export function formatAuctionDay(storedIso: string, locale: string): string {
  const date = new Date(storedIso)
  if (Number.isNaN(date.getTime())) return storedIso
  return date.toLocaleDateString(locale, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
}
