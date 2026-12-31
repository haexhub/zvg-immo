// Per-auction checks of the enrich worker.

import type { PlatformCrawler } from '~/server/crawlers/types'
import type { Auction } from '~/types/auction'
import { hostLimiter } from '~/server/utils/host-limiter'

/** Any enrichOne-populated field counts — some platforms yield only structured
 *  values or a photo gallery, no description/attachments. */
export function hasDetailFields(a: Auction): boolean {
  return a.description != null
    || a.attachments.length > 0
    || a.sourceLivingAreaSqm != null
    || a.sourceLandAreaSqm != null
    || a.sourceRooms != null
    || (a.photoUrls?.length ?? 0) > 0
    || a.lat != null
}

/** True while a host this auction would download from is paused. Running the
 *  document and photo steps then would only record failures. */
export function downloadsPaused(a: Auction): boolean {
  // The portal's own URL stands in for attachments behind a local proxy path.
  const urls = [a.detailUrlUpstream, a.detailUrl, ...a.attachments.map((x) => x.proxyUrl), ...(a.photoUrls ?? [])]
  return urls.some((url) => url != null && hostLimiter.isPaused(url))
}

/** Parallel workers behind a portal that allows one request every few seconds
 *  would queue until their own download timeouts fire. */
export function enrichWorkers(
  todo: readonly { platform: string }[],
  byPlatform: ReadonlyMap<string, PlatformCrawler>,
  max: number,
): number {
  return todo.every((a) => byPlatform.get(a.platform)?.enrichSerially) ? 1 : max
}
