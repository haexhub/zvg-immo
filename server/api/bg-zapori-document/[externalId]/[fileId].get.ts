// zapori.mjs.bg's attachment blobs are served behind a signed URL
// (`?t=<timestamp>&h=<hash>`) that expires — the link stored on the auction
// at enrich time goes stale long before the auction itself concludes. This
// re-fetches the announcement live (same call as crawlers/bg/detail.ts's
// enrichOne) to get a fresh signed href for the requested attachment and
// redirects there, so the link in the UI never goes stale.

import { BG_API_BASE, UA } from '../../../crawlers/bg/constants'
import { readAuctionRecord } from '../../../utils/auction-record'
import { isSafePathSegment } from '../../../utils/path-segment'

interface BgAttachmentBlob {
  href: string | null
}

interface BgAttachment {
  id: number
  blob: BgAttachmentBlob | null
}

interface BgDetail {
  attachments: BgAttachment[] | null
}

// The route is anonymous: one upstream request per announcement and minute, no
// matter how often it is called, and none for auctions we do not know.
const CACHE_MS = 60_000
const cache = new Map<string, { at: number; detail: Promise<BgDetail> }>()

async function fetchDetail(externalId: string): Promise<BgDetail> {
  const res = await fetch(`${BG_API_BASE}/announcements/${externalId}`, {
    headers: { Accept: 'application/json', 'User-Agent': UA },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    throw createError({ statusCode: 502, statusMessage: `zapori.mjs.bg detail: HTTP ${res.status}` })
  }
  return (await res.json()) as BgDetail
}

/** Failures are cached too, so a broken announcement is not asked for on every click. */
function cachedDetail(externalId: string): Promise<BgDetail> {
  const now = Date.now()
  for (const [key, entry] of cache) if (now - entry.at >= CACHE_MS) cache.delete(key)
  let entry = cache.get(externalId)
  if (!entry) {
    entry = { at: now, detail: fetchDetail(externalId) }
    cache.set(externalId, entry)
  }
  return entry.detail
}

export default defineEventHandler(async (event) => {
  const externalId = String(event.context.params?.externalId ?? '')
  const fileId = String(event.context.params?.fileId ?? '')
  if (!isSafePathSegment(externalId) || !isSafePathSegment(fileId)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid externalId/fileId' })
  }
  if (!(await readAuctionRecord('bg-zapori', externalId))) {
    throw createError({ statusCode: 404, statusMessage: 'auction not found' })
  }

  const d = await cachedDetail(externalId)
  const href = d.attachments?.find((att) => String(att.id) === fileId)?.blob?.href
  if (!href) {
    throw createError({ statusCode: 404, statusMessage: 'attachment not found' })
  }
  return sendRedirect(event, href, 302)
})
