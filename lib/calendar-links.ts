// Client-side calendar links for an auction's Versteigerungstermin — no backend
// involved, so these are pure string builders the detail page renders as
// plain <a> hrefs (Google/Outlook web deeplinks) or a download link (.ics).

import { auctionInstant, isDateOnly } from './auction-time'

export interface CalendarEvent {
  title: string
  description?: string
  location?: string
  /** Stored auction date: the wall clock at the auction place (lib/auction-time.ts). */
  startIso: string
  country: string
}

/** Versteigerungstermine don't carry an end time upstream — 2 hours covers the
 *  typical hearing without under-blocking the calendar. */
const DEFAULT_DURATION_HOURS = 2

/** Start and end as extended ISO strings. A date without a time is an all-day
 *  event (exclusive end). Without a known zone the times stay floating, i.e.
 *  without a trailing Z, so the calendar shows the clock time of the place. */
function eventBounds(event: CalendarEvent): { start: string; end: string; allDay: boolean } {
  const allDay = isDateOnly(event.startIso)
  const instant = allDay ? null : auctionInstant(event.startIso, event.country)
  const start = instant ?? new Date(event.startIso)
  const end = new Date(start.getTime() + (allDay ? 24 : DEFAULT_DURATION_HOURS) * 3_600_000)
  const iso = (d: Date) => allDay ? d.toISOString().slice(0, 10) : `${d.toISOString().slice(0, 19)}${instant ? 'Z' : ''}`
  return { start: iso(start), end: iso(end), allDay }
}

/** Basic format required by Google Calendar and the .ics spec: YYYYMMDDTHHMMSS. */
function toBasic(iso: string): string {
  return iso.replace(/[-:]/g, '')
}

export function googleCalendarUrl(event: CalendarEvent): string {
  const { start, end } = eventBounds(event)
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${toBasic(start)}/${toBasic(end)}`,
  })
  if (event.description) params.set('details', event.description)
  if (event.location) params.set('location', event.location)
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

export function outlookCalendarUrl(event: CalendarEvent): string {
  const { start, end, allDay } = eventBounds(event)
  const params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: event.title,
    startdt: start,
    enddt: end,
  })
  if (allDay) params.set('allday', 'true')
  if (event.description) params.set('body', event.description)
  if (event.location) params.set('location', event.location)
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`
}

function icsEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n')
}

/** Returns a `data:` URI for a minimal single-event .ics file, suitable as an `<a download>` href. */
export function icsDataUrl(event: CalendarEvent): string {
  const { start, end, allDay } = eventBounds(event)
  const type = allDay ? ';VALUE=DATE' : ''
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//zvg-immo//auction-detail//DE',
    'BEGIN:VEVENT',
    `UID:${toBasic(start)}-${Math.random().toString(36).slice(2)}@zvg-immo`,
    `DTSTAMP:${toBasic(new Date().toISOString().slice(0, 19))}Z`,
    `DTSTART${type}:${toBasic(start)}`,
    `DTEND${type}:${toBasic(end)}`,
    `SUMMARY:${icsEscape(event.title)}`,
  ]
  if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`)
  if (event.location) lines.push(`LOCATION:${icsEscape(event.location)}`)
  lines.push('END:VEVENT', 'END:VCALENDAR')
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join('\r\n'))}`
}
