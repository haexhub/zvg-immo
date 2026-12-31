import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { AT_REGION_NAMES, UA } from './constants'
import { buildSearchUrl, parseListingHtml } from './list'

/** Overbids are due 14 days after publication and then still have to be
 *  decided. No longer: the notices stay online only for a month or two. */
const OVERBID_DAYS = 22
/** Next look at a result whose later award could not be told apart. */
const UNCLEAR_RETRY_DAYS = 7
/** For the court to publish an award after opening the written offers. */
const OFFER_DECISION_DAYS = 14
/** More notices than this for one day, title and postcode: not told apart. */
const MAX_NOTICES = 12
const HEADING = /^(Zuschlag|Schriftliche Anbote|Entfall|Versteigerung|Verschiebung)/

type Final = Extract<FetchedResult, { state: 'final' }>

interface Notice {
  heading: string
  authority: string
  caseNumber: string
  ez: string | null
  result: FetchedResult
}

const squash = (value: string) => value.replace(/\s+/g, ' ').trim()
/** Lower case, words and numbers set off by single spaces, padded so that
 *  "teststrasse 1" is not found inside "teststrasse 10". */
const words = (value: string) => ` ${value.toLowerCase().replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
/** The lot a heading names: "Zuschlag ohne Überbot - Top 1" → "Top 1". */
const lotOf = (heading: string) => heading.match(/ - (.+)$/)?.[1]

/** "15.1.2027" plus some days; null without a date. */
function daysAfter(date: string | undefined, days: number): Date | null {
  const [day, month, year] = date?.split('.').map(Number) ?? []
  return year ? new Date(Date.UTC(year, month! - 1, day! + days)) : null
}

/** Edicts never change their address: the outcome is either written into the
 *  announced edict or published as a new notice. */
export function parseAtNotice(html: string, now = new Date()): Notice {
  // Below this mark the portal repeats the superseded versions.
  const $ = load(html.split('Änderungsprotokoll')[0]!)
  const heading = $('h1 small').map((_, el) => squash($(el).text())).get().find((text) => HEADING.test(text))
  const court = squash($('#title2').text()).match(/^([^,]+),\s*(.+)$/)
  if (!heading || !court) throw new Error('edikte.justiz.gv.at result: not a notice')
  const text = squash($.root().text())
  const final = { state: 'final', currency: 'EUR', rental: false } as const
  const notice = (result: FetchedResult): Notice => ({
    heading, authority: court[1]!.trim(), caseNumber: court[2]!.trim(),
    ez: text.match(/(?:Einlagezahl:|\bEZ\b:?)\s*(\d+)/)?.[1] ?? null, result,
  })

  if (heading.startsWith('Entfall')) return notice({ ...final, outcome: 'cancelled', price: null })
  if (heading.startsWith('Schriftliche Anbote')) {
    // Nobody bid at the auction, but written offers may still win the lot, and
    // the notice stays as it is whether or not one comes in. So never 'no_bid'.
    // Said at once: the notice can be gone by the time the round is over.
    if (!/beim Versteigerungstermin kein Bietanbot abgegeben/.test(text)) {
      throw new Error('edikte.justiz.gv.at result: written offers without the statement that there was no bid')
    }
    const DATE = String.raw`(\d{1,2}\.\d{1,2}\.\d{4})`
    const opening = text.match(new RegExp(`Tagsatzung am ${DATE}`))?.[1]
      ?? text.match(new RegExp(`die am ${DATE} endet`))?.[1]
    const recheckAt = daysAfter(opening, OFFER_DECISION_DAYS)
    if (!recheckAt) throw new Error('edikte.justiz.gv.at result: written offers with no date')
    return notice({ ...final, outcome: 'no_bid_hearing', price: null, ...(now < recheckAt && { recheckAt }) })
  }
  if (!heading.startsWith('Zuschlag')) return notice({ state: 'pending' })

  const amount = text.match(/um das Meistbot von ([\d.]+(?:,\d+)?) ?EUR zugeschlagen/)?.[1]
  const price = Number(amount?.replace(/\./g, '').replace(',', '.'))
  if (!(price > 0)) throw new Error(`edikte.justiz.gv.at result: no amount in "${heading}"`)
  if (/^Zuschlag mit Überbot/.test(heading)) {
    const published = text.match(/Bekannt gemacht am:? ?(\d{2}\.\d{2}\.\d{4})/)?.[1]
    const recheckAt = daysAfter(published, OVERBID_DAYS)
    if (!recheckAt) throw new Error('edikte.justiz.gv.at result: no publication date')
    return notice({ ...final, outcome: 'awarded', price, ...(now < recheckAt && { recheckAt }) })
  }
  return notice({ ...final, outcome: 'awarded', price })
}

/** Null for a page that is gone: announced edicts are removed after a while. */
async function fetchPage(url: string): Promise<string | null> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'de-AT,de;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`edikte.justiz.gv.at result: HTTP ${res.status}`)
  return res.text()
}

/** The notices published for the hearing day that fit this lot's facts, other
 *  than the stored one; null when they cannot be searched. */
async function lotNotices(ref: ResultRef, lot: string | undefined): Promise<Notice[] | null> {
  const { externalId, detailUrl, day, region, authority, caseNumber, title, address, description } = ref
  const regionCode = Object.keys(AT_REGION_NAMES).find((code) => AT_REGION_NAMES[code] === region)
  if (!day || !regionCode || !authority || !caseNumber || !title) return null
  const [year, month, date] = day.split('-').map(Number)
  const hearing = new Date(year!, month! - 1, date)
  const html = await fetchPage(buildSearchUrl(regionCode, hearing, hearing))
  const list = html == null ? null : parseListingHtml(html, regionCode, 'at-edikte')
  if (!list?.complete) throw new Error('edikte.justiz.gv.at result: not a complete result list')

  const postcode = address?.match(/\b(\d{4}) \p{L}/u)?.[1]
  // Stored as "Street 1, 1130 Wien" once the detail page was read.
  const street = address?.match(/^(.+),\s*\d{4} \p{L}[^,]*$/u)?.[1]
  const rows = list.auctions.filter((row) =>
    row.externalId !== externalId
    && /^(Zuschlag|Schriftliche Anbote|Entfall)/.test(row.auctionDateText ?? '')
    && squash(row.title ?? '') === squash(title)
    && (!postcode || row.address?.startsWith(postcode))
    && (!street || words(row.address ?? '').includes(words(street))))
  if (rows.length > MAX_NOTICES) return null

  const ez = description?.match(/Grundbuch: [^\n]*, EZ (\d+)/)?.[1]
  const matches: Notice[] = []
  for (const row of rows) {
    const page = await fetchPage(new URL(row.detailUrlUpstream!, detailUrl).href)
    // It could be the one that settles this lot.
    if (page == null) return null
    const notice = parseAtNotice(page)
    if (notice.authority !== authority || notice.caseNumber !== caseNumber) continue
    if (ez && notice.ez && notice.ez !== ez) continue
    const other = lotOf(notice.heading)
    if (lot && other && words(lot) !== words(other)) continue
    matches.push(notice)
  }
  return matches
}

const allowsOverbid = (notice: Notice) => notice.heading.startsWith('Zuschlag mit Überbot')
const followsOverbid = (notice: Notice) => notice.heading.startsWith('Zuschlag nach Überbot')
const priceOf = ({ result }: Notice) => (result.state === 'final' ? result.price ?? 0 : 0)
/** At least a quarter higher, compared in cents: floating point would reject the exact quarter. */
const outbids = (later: number, earlier: number) => Math.round(later * 100) * 4 >= Math.round(earlier * 100) * 5

/** The one notice of this lot, or null. Flats of one house can share every
 *  fact, so two amounts open to a higher offer mean two lots. */
function onlyNotice(matches: Notice[]): Notice | null {
  // An award after a higher offer replaces the one that allowed it.
  const after = matches.filter(followsOverbid)
  if (after.length === 0) return matches.length === 1 ? matches[0]! : null
  const before = matches.filter(allowsOverbid)
  // Besides a later award, one that allowed no higher offer is another lot's,
  // and either could be this one.
  if (matches.some((match) => match.heading.startsWith('Zuschlag ohne Überbot'))) return null
  const fits = before.length === 0 || (before.length === 1 && outbids(priceOf(after[0]!), priceOf(before[0]!)))
  return after.length === 1 && fits ? after[0]! : null
}

/** The stored amount allowed a higher offer, and the time for one is over. */
async function settleOutbid(ref: ResultRef, lot: string | undefined, own: Final): Promise<FetchedResult> {
  const matches = await lotNotices(ref, lot)
  const after = matches?.filter((match) => followsOverbid(match) && outbids(priceOf(match), own.price!))
  if (after?.length === 0) return own
  // Another amount open to a higher offer: the later award may be that lot's.
  if (after?.length === 1 && !matches!.some(allowsOverbid)) return after[0]!.result
  return undecided(own)
}

/** Shown as it is, but looked at again. */
const undecided = (own: Final): Final => ({ ...own, recheckAt: new Date(Date.now() + UNCLEAR_RETRY_DAYS * 24 * 60 * 60_000) })

export async function fetchResult(ref: ResultRef): Promise<FetchedResult> {
  const stored = await fetchPage(ref.detailUrl)
  const parsed = stored == null ? null : parseAtNotice(stored)
  const own = parsed?.result ?? null
  // Once the round for written offers is over, an award may have followed.
  const awardMayFollow = own?.state === 'final' && own.outcome === 'no_bid_hearing' && !own.recheckAt
  // A higher offer may have won, published as a notice of its own.
  const lot = parsed ? lotOf(parsed.heading) : undefined
  if (own?.state === 'final' && !own.recheckAt && allowsOverbid(parsed!)) return settleOutbid(ref, lot, own)
  if (own?.state === 'final' && !awardMayFollow) return own
  const matches = await lotNotices(ref, lot)
  if (!matches && awardMayFollow) return undecided(own as Final)
  // What the stored page proves is only superseded by an award.
  const usable = awardMayFollow ? matches?.filter((match) => match.heading.startsWith('Zuschlag')) : matches
  return (usable && onlyNotice(usable))?.result ?? own ?? { state: 'pending' }
}
