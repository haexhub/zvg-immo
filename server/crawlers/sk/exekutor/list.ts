import type { Auction } from '~/types/auction'
import { toAuctionWallClock } from '~/lib/auction-time'
import { COUNTRY, SK_REGIONS } from '../constants'
import { EXEKUTOR_PLATFORM_ID, ISSUE_WINDOW, issueUrl, noticeUrl, OV_INDEX } from './constants'
import { fetchOv } from './fetch'
import { parseIssue, parseNewestIssue, type IssueEntry } from './issues'
import { parseAnnouncement, parseCorrection, type Announcement, type Correction } from './notice'

/** Published issues and notices never change, and the first run costs several
 *  hundred requests. */
export interface ExekutorCache {
  issues: Map<number, IssueEntry[]>
  notices: Map<string, Announcement | Correction | null>
}

const processCache: ExekutorCache = { issues: new Map(), notices: new Map() }

async function cached<K, V>(map: Map<K, V>, key: K, load: () => Promise<V>): Promise<V> {
  if (!map.has(key)) map.set(key, await load())
  return map.get(key)!
}

const caseKey = (s: string) => s.replace(/\s/g, '').toUpperCase()

function apply(announced: Map<string, Announcement>, c: Correction): void {
  const matches = announced.has(c.ref)
    ? [c.ref]
    : [...announced].filter(([, a]) => caseKey(a.caseNumber) === caseKey(c.caseNumber)
      && a.auctionDateIso.slice(0, 10) === c.originalDate).map(([x]) => x)
  for (const x of matches) {
    if (c.cancels) announced.delete(x)
    else if (c.newDateIso) announced.set(x, { ...announced.get(x)!, auctionDateIso: c.newDateIso })
  }
}

function toAuction(x: string, formularId: string, a: Announcement): Auction {
  const url = noticeUrl(formularId)
  return {
    platform: EXEKUTOR_PLATFORM_ID,
    country: COUNTRY,
    region: SK_REGIONS[0]!.name,
    externalId: x,
    title: a.title,
    caseNumber: a.caseNumber,
    authority: 'Súdny exekútor',
    address: a.address,
    description: a.description,
    marketValueText: a.marketValue ? `${a.marketValue} EUR` : null,
    marketValue: a.marketValue,
    marketValueEur: a.marketValue,
    currency: 'EUR',
    startingBid: a.startingBid ?? undefined,
    sourceLandAreaSqm: a.landAreaSqm,
    auctionDateText: a.auctionDateIso,
    auctionDateIso: a.auctionDateIso,
    cancelled: false,
    sourceUpdatedIso: null,
    detailUrl: url,
    detailUrlUpstream: url,
    pdfUrl: null,
    pdfUrlUpstream: null,
    // The notice's PDF names the owners, so it is linked, not collected.
    attachments: [],
    photoCount: 0,
    thumbnailUrl: null,
  }
}

/** Announced executor auctions of property from today on. */
export async function fetchAllListings(now = new Date(), known = processCache, window = ISSUE_WINDOW): Promise<Auction[]> {
  const newest = parseNewestIssue(await fetchOv(OV_INDEX))
  const announced = new Map<string, Announcement>()
  const formulars = new Map<string, string>()
  // Oldest first, so a correction always finds what it corrects.
  for (let id = newest - window + 1; id <= newest; id++) {
    const entries = await cached(known.issues, id, async () => parseIssue(await fetchOv(issueUrl(id))))
    for (const { x, formularId, correction } of entries) {
      const notice = await cached(known.notices, formularId, async () => {
        const html = await fetchOv(noticeUrl(formularId))
        return correction ? parseCorrection(html) : parseAnnouncement(html)
      })
      if (!notice) continue
      if ('cancels' in notice) apply(announced, notice)
      else {
        announced.set(x, notice)
        formulars.set(x, formularId)
      }
    }
  }
  const today = toAuctionWallClock(now.toISOString(), COUNTRY)!.slice(0, 10)
  return [...announced]
    .filter(([, a]) => a.auctionDateIso.slice(0, 10) >= today)
    .map(([x, a]) => toAuction(x, formulars.get(x)!, a))
}
