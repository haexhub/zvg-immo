import type { Auction } from '~/types/auction'
import { toAuctionWallClock } from '~/lib/auction-time'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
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

type Announced = Map<string, Announcement & { formularId: string }>

function apply(announced: Announced, c: Correction): void {
  // Some corrections refer to the notice's page id instead of its number.
  const referred = [...announced].find(([x, a]) => x === c.ref || a.formularId === c.ref)
  const matches = referred
    ? [referred[0]]
    : [...announced].filter(([, a]) => caseKey(a.caseNumber) === caseKey(c.caseNumber)
      && a.auctionDateIso.slice(0, 10) === c.originalDate).map(([x]) => x)
  for (const x of matches) {
    if (c.cancels) announced.delete(x)
    else if (c.newDate) {
      const a = announced.get(x)!
      announced.set(x, { ...a, auctionDateIso: `${c.newDate}T${c.newTime ?? a.auctionDateIso.slice(11)}` })
    }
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

/** A few broken notices are left out and asked for again next run; many mean
 *  the gazette itself is off. */
const MAX_FAILED_NOTICES = 5

/** Announced executor auctions of property from today on. */
export async function fetchAllListings(now = new Date(), known = processCache, window = ISSUE_WINDOW): Promise<Auction[]> {
  const newest = parseNewestIssue(await fetchOv(OV_INDEX))
  const announced: Announced = new Map()
  let failed = 0
  // Oldest first, so a correction always finds what it corrects.
  for (let id = newest - window + 1; id <= newest; id++) {
    const entries = await cached(known.issues, id, async () => parseIssue(await fetchOv(issueUrl(id))))
    for (const { x, formularId, correction } of entries) {
      let notice
      try {
        notice = await cached(known.notices, formularId, async () => {
          const html = await fetchOv(noticeUrl(formularId))
          return correction ? parseCorrection(html) : parseAnnouncement(html)
        })
      } catch (err) {
        if (err instanceof SourceRateLimitedError || ++failed > MAX_FAILED_NOTICES) throw err
        console.warn(`[sk-exekutor] notice ${x} left out:`, err instanceof Error ? err.message : err)
        continue
      }
      if (!notice) continue
      if ('cancels' in notice) apply(announced, notice)
      else announced.set(x, { ...notice, formularId })
    }
  }
  const today = toAuctionWallClock(now.toISOString(), COUNTRY)!.slice(0, 10)
  return [...announced]
    .filter(([, a]) => a.auctionDateIso.slice(0, 10) >= today)
    .map(([x, a]) => toAuction(x, a.formularId, a))
}
