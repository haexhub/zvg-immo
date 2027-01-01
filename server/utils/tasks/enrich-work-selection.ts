import { dropInlinePhotos } from '~/lib/inline-photos'
import type { Auction, CrawlResult } from '~/types/auction'
import { MULTI_PLATFORM } from '~/lib/auction-constants'
import { platforms } from '~/server/crawlers/registry'
import { iterateAuctionRecords, readAuctionRecordsByKeys, type AuctionRecord } from '~/server/utils/auction-record'
import { readArchivedAuctionSnapshot } from '~/server/utils/archived-auction'
import { throwIfTaskAborted } from '~/server/utils/exclusive-task'
import { runPool } from '~/server/utils/run-pool'
import type { StoredMarketValue } from '~/server/utils/exchange-rate'
import { cacheKey, readVerkehrswertCache } from '~/server/utils/verkehrswert-cache'
import { loadRatesOrPegged } from '~/server/utils/exchange-rate'
import { interleaveByPlatform } from '~/server/utils/interleave-by-platform'
import { pickDocumentImageCandidates } from '~/server/utils/extract/document-image-candidates'
import { upstreamUpdatedSinceDetail, type readAuctionFetchStates } from '~/server/utils/auction-fetch-state'
import type { readLatestArtifactVersions } from '~/server/utils/artifact-version-state'
import { detailParserOutdated } from './detail-parser-epochs'
import type { EnrichOptions } from './enrich-worker'

// Snapshot reads in flight for a scoped run; leaves room in the DB pool.
const SNAPSHOT_CONCURRENCY = 4
const MAX_PHOTO_FAILURES = 3
const PHOTO_FAILURE_RETRY_COOLDOWN_HOURS = 24
// Bumping this re-mines every current auction's photos once. 7: cover-page
// photos, pictures stored as strips, no more scan layers. 9: no more scanned
// text pages, whole source galleries instead of the first dozen. 10: PDF
// pictures turned the way their page shows them. 11: no more watermark layers
// and colour layers of scans.
const PHOTO_PIPELINE_VERSION = 11
// Same, but only for auctions that show no photo. 8: photos cropped from the
// rendered pages of scanned documents, which only run when nothing else is found.
// Never lower than PHOTO_PIPELINE_VERSION.
const EMPTY_GALLERY_PIPELINE_VERSION = 11

/** What the run-start eligibility check (and the EUR-conversion fallback) needs
 *  from a stored auction. The full record — extraction, photos, description —
 *  is re-read per auction when it is actually processed; keeping every record
 *  of the table for the whole (hours-long) run cost ~220-350 MB of heap. */
export interface StoredAuctionSummary {
  hasExtraction: boolean
  photoCount: number
  marketValue: StoredMarketValue
}

/** Extracts the fields needed for eligibility from one stored auction record. */
export function summarizeRecord(record: AuctionRecord): StoredAuctionSummary {
  const { auction } = record
  return {
    hasExtraction: auction.extraction != null,
    photoCount: auction.extraction?.photos?.length ?? 0,
    marketValue: { currency: auction.currency, marketValue: auction.marketValue, marketValueEur: auction.marketValueEur },
  }
}

/** Summaries of every stored auction (optionally of one country), folded from a
 *  streamed read so only one block of records is ever in memory. */
export async function readStoredAuctionSummaries(country?: string): Promise<Map<string, StoredAuctionSummary>> {
  const summaries = new Map<string, StoredAuctionSummary>()
  for await (const record of iterateAuctionRecords(country)) {
    summaries.set(cacheKey(record.auction.platform, record.auction.externalId), summarizeRecord(record))
  }
  return summaries
}

/** Builds a crawlAll()-shaped result for exactly the requested identities,
 *  read by key from the store (`summaries`, returned alongside, is what
 *  prepareEnrichWork needs for them) — instead of paying for a live crawlAll()
 *  to rediscover auctions the caller already knows about. */
export async function loadScopedRetryResult(
  identities: { platform: string; externalId: string }[],
  capturedAt: string,
  signal?: AbortSignal,
): Promise<{
  result: CrawlResult & { errors: [] }
  summaries: Map<string, StoredAuctionSummary>
  /** Without details and without an archived snapshot: only a crawl can fill these. */
  skipped: { platform: string; externalId: string }[]
}> {
  const records = await readAuctionRecordsByKeys(identities)
  // Without a details row every crawl-owned field of the record is empty, and
  // writing that would become a blank first version (see reprocess-persist.ts).
  const auctions: Auction[] = []
  const skipped: { platform: string; externalId: string }[] = []
  await runPool([...records.values()], SNAPSHOT_CONCURRENCY, async ({ auction, detailsId }) => {
    throwIfTaskAborted(signal)
    if (detailsId != null) {
      auctions.push(auction)
      return
    }
    const archived = await readArchivedAuctionSnapshot(auction.platform, auction.externalId)
    if (archived) auctions.push({ ...archived, lat: auction.lat, lng: auction.lng })
    else skipped.push({ platform: auction.platform, externalId: auction.externalId })
  })
  return {
    summaries: new Map([...records].map(([key, record]) => [key, summarizeRecord(record)])),
    result: {
      platform: MULTI_PLATFORM, source: '', countries: [...new Set(auctions.map((a) => a.country))],
      // Replayed from stored records, not crawled — no platform may be marked
      // as freshly crawled here, or every auction outside this scoped retry
      // would read as disappeared.
      platformsSucceeded: [],
      regions: [], fetchedAt: capturedAt, totalReported: null, auctions, errors: [],
    },
    skipped,
  }
}

/** Builds the ordered work list and the per-auction helpers for an enrich run. */
export async function prepareEnrichWork({
  opts,
  auctions,
  fetchStates,
  artifactVersions,
  stored,
}: {
  opts: EnrichOptions
  auctions: Auction[]
  fetchStates: Awaited<ReturnType<typeof readAuctionFetchStates>>
  artifactVersions: Awaited<ReturnType<typeof readLatestArtifactVersions>>
  stored: Map<string, StoredAuctionSummary>
}) {
  const byPlatform = new Map(platforms.map((p) => [p.id, p]))
  // opts.identities means `auctions` is already exactly the caller's scoped
  // retry set (see runEnrich) — treat it like force everywhere below, so a
  // manual "retry this one" / "retry failed" click always re-archives what
  // was asked for, regardless of whether it currently looks done.
  const scopedForce = opts.force || (opts.identities?.length ?? 0) > 0
  // Unconditional: enrichOne can still reveal a non-EUR value (HU, PL).
  const rates = await loadRatesOrPegged()
  // Re-read below, right before the tail loop: geocode runs 30 min before
  // enrich (see nuxt.config.ts) but can still be writing this cache while
  // enrich's own crawl+worker phase is in flight, so a stale snapshot taken
  // here would miss Verkehrswerte that "just arrived" mid-run.
  let vwCache = await readVerkehrswertCache()

  // Reasons to (re)fetch detail: the stored detail predates a parser fix
  // (detail-parser-epochs.ts), the source changed, no detail fetch recorded
  // yet, OR the previous snapshot never recorded one (`detailFetchedAt`
  // absent) — meaning enrichOne either never ran or ran before the marker
  // existed and is due for a one-shot backfill. Once the marker is set, the
  // listing drops out of the todo list even if it legitimately has no
  // attachments/description (which would otherwise cause endless retries).
  // A resumed run forces only what it had not stored before the restart; the
  // rest is checked like in an ordinary run.
  const forced = (a: Auction): boolean => {
    if (!scopedForce) return false
    const fetchedAt = opts.doneSince ? fetchStates.get(cacheKey(a.platform, a.externalId))?.detailFetchedAt : null
    return fetchedAt == null || Date.parse(fetchedAt) < Date.parse(opts.doneSince!)
  }
  const needsEnrich = (a: Auction): boolean => {
    const crawler = byPlatform.get(a.platform)
    if (!crawler?.enrichOne) return false
    const key = cacheKey(a.platform, a.externalId)
    const prev = fetchStates.get(key)
    return forced(a) || !prev?.detailFetchedAt || detailParserOutdated(a.platform, prev.detailFetchedAt) || upstreamUpdatedSinceDetail(a, prev)
  }
  const needsDocumentSetCheck = (a: Auction): boolean => {
    const key = cacheKey(a.platform, a.externalId)
    const latestArtifact = artifactVersions.get(key)
    const prev = fetchStates.get(key)
    // Platforms whose list crawl carries no attachments (zvg-portal, zvbawu,
    // alo, …) only know them from the stored detail fetch — without that
    // fallback a detail-fetched auction whose document set never got archived
    // (download failed, set incomplete) would never re-enter the todo list.
    const attachmentCount = a.attachments.length > 0 ? a.attachments.length : prev?.attachments.length ?? 0
    return (
      forced(a) ||
      (!latestArtifact && (attachmentCount > 0 || prev?.detailFetchedAt == null)) ||
      // An empty set although attachments are known: written by runs that
      // archived the list shape after a failed detail fetch. Only a complete
      // download replaces it, so a dead link keeps retrying, like a missing set.
      (latestArtifact?.documentCount === 0 && attachmentCount > 0) ||
      // The refetch after a parser change found documents the archive lacks.
      // Compared with the run-start state, so this holds for that one run only.
      (latestArtifact != null && prev?.detailFetchedAt != null &&
        detailParserOutdated(a.platform, prev.detailFetchedAt) &&
        attachmentCount > latestArtifact.documentCount) ||
      upstreamUpdatedSinceDetail(a, prev)
    )
  }
  const nativePhotoUrls = (a: Auction): string[] => [
    ...a.attachments
      .filter(
        (att) =>
          att.kind === 'photo' &&
          /^https?:\/\/.*\.(?:jpe?g|png|webp)(?:[?#]|$)/i.test(att.proxyUrl),
      )
      .map((att) => att.proxyUrl),
    ...(a.photoUrls ?? []),
  ]
  const targetPhotoPipelineVersion = (a: Auction): number =>
    (stored.get(cacheKey(a.platform, a.externalId))?.photoCount ?? 0) === 0
      ? EMPTY_GALLERY_PIPELINE_VERSION
      : PHOTO_PIPELINE_VERSION
  // Whether a locked-out listing (photoFailures >= MAX_PHOTO_FAILURES) or an
  // empty gallery (galleryMissing below) is past its cooldown and can retry
  // again — see PHOTO_FAILURE_RETRY_COOLDOWN_HOURS. A never-attempted timestamp (older
  // rows predating this column) counts as elapsed rather than blocking
  // eligibility on a value that doesn't exist yet.
  const nowMs = Date.now()
  function cooldownElapsed(lastAttemptedAt: string | null | undefined): boolean {
    if (!lastAttemptedAt) return true
    return nowMs - new Date(lastAttemptedAt).getTime() >= PHOTO_FAILURE_RETRY_COOLDOWN_HOURS * 60 * 60 * 1000
  }
  // A prior attempt may never have run the actual photo pipeline or may
  // have thrown before completing. `photosCheckedAt` unset means "never
  // attempted". `photoPipelineVersion` lets one improved pipeline pass
  // revisit older confirmed-empty false negatives. Bounded by
  // MAX_PHOTO_FAILURES so a listing whose PDF/URLs genuinely cannot be
  // mined doesn't retry forever — unless the cooldown since the last
  // attempt has elapsed (see cooldownElapsed above).
  // This function runs twice per candidate: once here at the 'eligibility'
  // phase (pre-enrichOne, to decide whether the auction enters `todo` at
  // all) and again from enrich-worker.ts's per-auction loop at the default
  // 'extraction' phase, right after enrichOne mutated `a` (to decide whether
  // to actually spend a fetch). `a.attachments`/nativePhotoUrls(a) are a
  // meaningful "is there still a source" signal for platforms whose crawl()
  // step already embeds them — but dga-ag's list.ts always returns
  // `attachments: []` and no photoUrls; the object's own gallery/catalog
  // link only exist behind the detail page enrichOne fetches. At the
  // 'eligibility' phase that would therefore always read as "no source" and
  // permanently block a photoPipelineVersion bump from ever rebuilding an
  // already-photographed dga-ag auction without an explicit force (lived
  // bug, fixed 2026-08-20 for S26-03-009 et al. via a one-off DB reset — this
  // bypass makes that unnecessary for future version bumps). The bypass must
  // NOT extend to the 'extraction' phase: if enrichOne itself throws (e.g. a
  // transient detail-fetch failure), `a.attachments` stays empty there too,
  // and treating that as "source present" would let the pipeline mark
  // itself done with zero photos — wiping a previously good photo set.
  // More minable documents than the stored detail knew: an appraisal uploaded
  // later, or one the parser did not recognise before. Counted, not compared by
  // URL, because signed links change on every fetch. The stored state has the
  // new documents from the next run on, so a failed attempt keeps itself due.
  const photoDocumentsDue = (a: Auction, state: ReturnType<typeof fetchStates.get>): boolean =>
    state != null && (
      state.photoFailures > 0 ||
      pickDocumentImageCandidates(a.attachments).length > pickDocumentImageCandidates(state.attachments).length
    )
  const needsPhotoBackfill = (a: Auction, phase: 'eligibility' | 'extraction' = 'extraction'): boolean => {
    const key = cacheKey(a.platform, a.externalId)
    const state = fetchStates.get(key)
    const photos = stored.get(key)?.photoCount ?? 0
    const targetVersion = targetPhotoPipelineVersion(a)
    const documentsAdded = photoDocumentsDue(a, state)
    const pipelineDue =
      state?.photosCheckedAt == null ||
      (state.photoPipelineVersion ?? 1) < targetVersion ||
      documentsAdded
    const belowFailureCap =
      (state?.photoFailures ?? 0) < MAX_PHOTO_FAILURES || cooldownElapsed(state?.photoLastAttemptedAt)
    // Nothing displayed although the source lists photos: the set was marked
    // checked on the list-crawl shape before its detail fetch (alo, bcpea, …)
    // or a later details version dropped it. `photosCheckedAt` alone would
    // keep that gallery empty for good. The cooldown keeps a gallery that
    // can't be mirrored at all from being re-downloaded on every run.
    const galleryMissing =
      photos === 0 &&
      (
        nativePhotoUrls(a).length > 0 ||
        (state?.photoUrls?.length ?? 0) > 0 ||
        (phase === 'eligibility' && (state?.attachments.some(
          (att) =>
            att.kind === 'photo' &&
            /^https?:\/\/.*\.(?:jpe?g|png|webp)(?:[?#]|$)/i.test(att.proxyUrl),
        ) ?? false))
      ) &&
      cooldownElapsed(state?.photoLastAttemptedAt)
    const dgaAgPreEnrichBypass = phase === 'eligibility' && a.platform === 'dga-ag'
    // The list crawl of zvg-portal and others carries no attachments, so a
    // failed attempt or a version rebuild has to find its source in the stored
    // detail.
    const storedSource =
      phase === 'eligibility' &&
      state != null &&
      (state.photoFailures > 0 || (state.photoPipelineVersion ?? 1) < targetVersion) &&
      (state.attachments.length > 0 || (state.photoUrls?.length ?? 0) > 0)
    const hasPlausiblePhotoSource =
      photos === 0 || nativePhotoUrls(a).length > 0 || a.attachments.length > 0 || dgaAgPreEnrichBypass || storedSource
    if (forced(a)) {
      return hasPlausiblePhotoSource && belowFailureCap
    }
    return (pipelineDue || galleryMissing) && hasPlausiblePhotoSource && belowFailureCap
  }
  const eligible = auctions.filter(
    (a) =>
      forced(a) ||
      !stored.get(cacheKey(a.platform, a.externalId))?.hasExtraction ||
      needsEnrich(a) ||
      needsDocumentSetCheck(a) ||
      needsPhotoBackfill(a, 'eligibility'),
  )
  // Due only because the pipeline improved: the auction already shows photos, so
  // it waits behind everything that still lacks something. Mining a large
  // appraisal takes many minutes, and a version bump makes every gallery due.
  const rebuildOnly = (a: Auction): boolean => {
    const key = cacheKey(a.platform, a.externalId)
    const known = stored.get(key)
    const state = fetchStates.get(key)
    return (
      !forced(a) &&
      known != null && known.hasExtraction && known.photoCount > 0 &&
      state?.photosCheckedAt != null && (state.photoPipelineVersion ?? 1) < targetPhotoPipelineVersion(a) &&
      !needsEnrich(a) &&
      !needsDocumentSetCheck(a) &&
      !photoDocumentsDue(a, state)
    )
  }
  const rebuilds = new Set(eligible.filter(rebuildOnly))
  const todo = [
    ...interleaveByPlatform(eligible.filter((a) => !rebuilds.has(a))),
    ...interleaveByPlatform([...rebuilds]),
  ]
  // A run can take hours: hold embedded photos only for auctions it works on.
  const selected = new Set(eligible)
  for (const a of auctions) if (!selected.has(a)) dropInlinePhotos(a)

  return {
    byPlatform,
    rates,
    vwCache,
    scopedForce,
    needsEnrich,
    needsDocumentSetCheck,
    nativePhotoUrls,
    targetPhotoPipelineVersion,
    needsPhotoBackfill,
    todo,
  }
}
