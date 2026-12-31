import type { Auction } from '~/types/auction'
import type { crawlAll } from '~/server/crawlers/registry'
import { applyAuctionExtraction } from '~/server/utils/auction-extraction'
import { readAuctionRecordsByKeys } from '~/server/utils/auction-record'
import { mergeStoredAuction } from '~/server/utils/auction-merge'
import { upsertCurrentAuctions } from '~/server/utils/current-auctions'
import { normalizeAuctionDescriptions } from '~/server/utils/description-normalization'
import { recordObservations } from '~/server/utils/history'
import { writeAuctionCrawlFetchState } from '~/server/utils/auction-fetch-state'
import { refreshExtractionSizes } from '~/server/utils/extract/reprocess-fields'
import { writeAuctionDetails } from '~/server/utils/auction-details'
import { rebuildAutomaticAuctionRelationships } from '~/server/utils/auction-relationships'
import { cacheKey, readVerkehrswertCache } from '~/server/utils/verkehrswert-cache'
import { isQueryReadTimeout } from '~/server/utils/db'
import { throwIfTaskAborted } from '~/server/utils/exclusive-task'

const RECORD_CHUNK_SIZE = 500
const TIMEOUT_RETRY_DELAY_MS = 5_000
// A database that stays stuck would otherwise cost one full query timeout per
// auction, hours for a whole crawl, while the run holds the task lock.
const MAX_CONSECUTIVE_DETAIL_TIMEOUTS = 3

/** Retries once after a query read timeout: a short database stall must not
 *  cost the bookkeeping of a whole run. Only for steps that are safe to repeat. */
async function retryOnTimeout<T>(step: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (!isQueryReadTimeout(err)) throw err
    console.warn(`[enrich] finalize step "${step}" timed out, retrying once`)
    await new Promise((resolve) => setTimeout(resolve, TIMEOUT_RETRY_DELAY_MS))
    throwIfTaskAborted(signal)
    return await run()
  }
}

export async function finalizeEnrichPersistence({
  result,
  persistedDetails,
  capturedAt,
  at,
  pushRunError,
  signal,
}: {
  result: Awaited<ReturnType<typeof crawlAll>>
  /** The run's country scope (the stored records are re-read per auction, not per country). */
  country?: string
  persistedDetails: Map<string, { marketValueEur: number | null; marketValueText: string | null }>
  capturedAt: string
  at: string
  pushRunError: (category: string, message: string, identity?: { platform?: string; externalId?: string }) => void
  signal?: AbortSignal
}) {
  /** Runs one step; a failure is reported by name and does not stop the
   *  steps after it. Returns whether the step succeeded. */
  async function runStep(step: string, run: () => Promise<void>): Promise<boolean> {
    throwIfTaskAborted(signal)
    try {
      await run()
      return true
    } catch (err) {
      throwIfTaskAborted(signal)
      console.error(`[enrich] finalize step "${step}" failed:`, err)
      pushRunError('finalize', `Abschluss-Schritt „${step}“ fehlgeschlagen: ${(err as Error).message}`)
      return false
    }
  }
  const retriedStep = (step: string, run: () => Promise<void>) => runStep(step, () => retryOnTimeout(step, run, signal))

  // Re-read shortly before the final projection so values produced while
  // this crawl was running are included.
  const vwCache = await readVerkehrswertCache()
  // Same for the stored records: the run-start snapshot predates hours of
  // concurrent reprocess/llm-batch-poll writes, and writing its extraction
  // back would roll a newer LLM result back to the old rules values.
  // ponytail: one re-read per finalize, not per auction — a reprocess write
  // landing during the loop below can still be overwritten for that identity;
  // closing that needs an expected-llm_analyzed_at check in writeAuctionDetails.
  for (const a of result.auctions) {
    throwIfTaskAborted(signal)
    if (a.marketValueEur != null) continue
    const hit = vwCache[cacheKey(a.platform, a.externalId)]
    if (!hit) continue
    a.marketValueEur = hit.marketValueEur
    a.marketValueText = hit.marketValueText
  }
  // Preserve structured details for list-only rows and overlay the latest
  // extraction before writing the current SQL projection. The re-read record
  // wins over the worker's in-memory entry: it already contains that entry's
  // write plus anything stored after it.
  const artifactVersionIds = new Map<string, number | null>()
  // Read per chunk of auctions: the whole table at once is ~350 MB, on top of
  // what the run's own preloaded records still hold at this point.
  const merged = await runStep('gespeicherte Daten lesen', async () => {
    for (let start = 0; start < result.auctions.length; start += RECORD_CHUNK_SIZE) {
      const chunk = result.auctions.slice(start, start + RECORD_CHUNK_SIZE)
      const records = await retryOnTimeout('gespeicherte Daten lesen', () => readAuctionRecordsByKeys(chunk), signal)
      for (const auction of chunk) {
        const record = records.get(cacheKey(auction.platform, auction.externalId))
        artifactVersionIds.set(cacheKey(auction.platform, auction.externalId), record?.artifactVersionId ?? null)
        if (auction.detailFetchedAt == null && record) mergeStoredAuction(auction, record.auction)
        const extraction = record?.auction.extraction ?? auction.extraction
        applyAuctionExtraction(auction, extraction ? refreshExtractionSizes(auction, extraction, record?.auction) : extraction)
      }
    }
    normalizeAuctionDescriptions(result.auctions)
  })
  // A partly written projection mixes old and new case numbers, which could
  // link unrelated auctions; the previous links stay until the next run.
  let rebuildRelationships = true
  // Unmerged list rows lack the stored details and position; writing them
  // would overwrite good data with gaps, so these steps need the merge.
  if (merged) {
    // Persist every current aggregate. Unchanged values do not create a new
    // auction_details version.
    let consecutiveTimeouts = 0
    const unstored = new Set(result.auctions)
    for (const a of result.auctions) {
      throwIfTaskAborted(signal)
      const persisted = persistedDetails.get(cacheKey(a.platform, a.externalId))
      if (
        persisted &&
        persisted.marketValueEur === a.marketValueEur &&
        persisted.marketValueText === a.marketValueText
      ) {
        unstored.delete(a)
        continue
      }
      try {
        await writeAuctionDetails(a, a.extraction ?? null, {
          artifactVersionId: artifactVersionIds.get(cacheKey(a.platform, a.externalId)) ?? null,
        })
        unstored.delete(a)
        consecutiveTimeouts = 0
      } catch (err) {
        pushRunError('auction_details', `auction_details ${a.platform}:${a.externalId}: ${(err as Error).message}`, a)
        consecutiveTimeouts = isQueryReadTimeout(err) ? consecutiveTimeouts + 1 : 0
        if (consecutiveTimeouts >= MAX_CONSECUTIVE_DETAIL_TIMEOUTS) {
          pushRunError('finalize', `Abschluss-Schritt „Auktionsdetails“ nach ${consecutiveTimeouts} Timeouts in Folge abgebrochen`)
          break
        }
      }
    }
    // After the details: detailFetchedAt says that they are stored, and a
    // resumed forced run skips what carries it.
    await retriedStep('Abrufstatus', () => writeAuctionCrawlFetchState(
      result.auctions.map((a) => unstored.has(a) ? { ...a, detailFetchedAt: undefined } : a),
    ))
    // Record the final enriched payload, not the earlier list-only regional
    // shape. This keeps each analytical observation complete with detail,
    // document, photo and extraction fields available at this run.
    await retriedStep('Verlauf', () => recordObservations(result, capturedAt, 'detail'))
    // Structured Postgres mirror for fast SQL filter queries (Daten-API, admin
    // tooling) — additive, no-op without NUXT_DATABASE_URL. See
    // server/utils/current-auctions.ts.
    // Retried per chunk: repeating saved chunks could overwrite a position the
    // geocode task has filled in since.
    const projected = await runStep('aktuelle Auktionen', async () => {
      let start = 0
      do {
        const chunk = result.auctions.slice(start, start + RECORD_CHUNK_SIZE)
        await retryOnTimeout('aktuelle Auktionen', () => upsertCurrentAuctions(chunk, at), signal)
        start += RECORD_CHUNK_SIZE
      } while (start < result.auctions.length)
    })
    rebuildRelationships = projected
  }
  // Associations are navigation metadata, never a merge. Rebuild only the
  // countries touched by this complete crawl result, after its current details
  // are visible to the relationship query.
  if (rebuildRelationships) {
    await retriedStep('Verknüpfungen', () => rebuildAutomaticAuctionRelationships(result.auctions.map((auction) => auction.country)))
  }
  for (const failure of result.errors) {
    pushRunError('crawl', `${failure.country}/${failure.region}: ${failure.message}`)
  }
}
