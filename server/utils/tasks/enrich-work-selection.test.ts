import { describe, expect, it, vi } from 'vitest'
import type { Auction, CuratedPhoto } from '~/types/auction'
import type { ArtifactVersionRef } from '../artifact-version-state'
import type { AuctionFetchState } from '../auction-fetch-state'
import type { AuctionRecord } from '../auction-record'

vi.mock('../../crawlers/registry', () => ({ platforms: [] }))
vi.mock('../auction-record', () => ({
  iterateAuctionRecords: vi.fn(),
  readAuctionRecordsByKeys: vi.fn(),
}))
vi.mock('../archived-auction', () => ({ readArchivedAuctionSnapshot: vi.fn(async () => null) }))
vi.mock('../exchange-rate', () => ({ loadRatesOrPegged: vi.fn(async () => ({})) }))
vi.mock('../verkehrswert-cache', () => ({
  cacheKey: (platform: string, externalId: string) => `${platform}:${externalId}`,
  readVerkehrswertCache: vi.fn(async () => ({})),
}))

const { readAuctionRecordsByKeys } = await import('../auction-record')
const { readArchivedAuctionSnapshot } = await import('../archived-auction')
const { loadScopedRetryResult, prepareEnrichWork, readStoredAuctionSummaries, summarizeRecord } = await import('./enrich-work-selection')

function auction(overrides: Partial<Auction> = {}): Auction {
  return {
    platform: 'dga-ag',
    country: 'de',
    region: 'Sachsen',
    externalId: 'S26-03-009',
    caseNumber: '',
    authority: 'SGA AG',
    title: 'Haus',
    address: null,
    marketValueEur: null,
    marketValueText: null,
    auctionDateIso: null,
    auctionDateText: null,
    cancelled: false,
    sourceUpdatedIso: null,
    pdfUrl: null,
    pdfUrlUpstream: null,
    detailUrl: null,
    detailUrlUpstream: null,
    // A fresh dga-ag crawl (list.ts) never carries attachments/photoUrls —
    // only enrichOne (not run yet at this point) populates them.
    attachments: [],
    description: null,
    photoCount: 0,
    thumbnailUrl: null,
    ...overrides,
  }
}

function fetchState(overrides: Partial<AuctionFetchState> = {}): AuctionFetchState {
  return {
    platform: 'dga-ag',
    externalId: 'S26-03-009',
    pdfUrl: null,
    pdfUrlUpstream: null,
    detailUrl: null,
    detailUrlUpstream: null,
    attachments: [],
    photoUrls: null,
    sourceUpdatedIso: null,
    detailFetchedAt: '2026-08-19T18:30:49.000Z',
    detailSourceUpdatedIso: null,
    enrichClaimedAt: null,
    llmBatchJob: null,
    llmArtifactVersionId: null,
    llmRulesHint: null,
    llmFailures: 0,
    llmLastAttemptedAt: null,
    llmClaimedAt: null,
    photosCheckedAt: '2026-08-19T18:30:49.000Z',
    photoFailures: 0,
    photoLastAttemptedAt: null,
    photoPipelineVersion: 11,
    updatedAt: '2026-08-19T18:30:49.000Z',
    ...overrides,
  }
}

function photo(file: string): CuratedPhoto {
  return { file, category: 'sonstiges', caption: null, isPropertyPhoto: true }
}

function artifactVersion(platform: string, externalId: string, documentCount = 1): ArtifactVersionRef {
  return { id: 1, platform, externalId, version: 1, setHash: 'hash', documentCount }
}

function recordWithPhotos(a: Auction, photoFiles: string[]): AuctionRecord {
  return {
    auction: {
      ...a,
      extraction: {
        propertyType: null,
        landAreaSqm: null,
        livingAreaSqm: null,
        rooms: null,
        units: null,
        source: 'rules',
        confidence: 'low',
        at: '2026-08-19T18:30:49.000Z',
        photos: photoFiles.map(photo),
      },
    },
    detailsId: null,
    detailsVersion: null,
    artifactVersionId: null,
  }
}

describe('prepareEnrichWork needsPhotoBackfill — dga-ag stale-version backfill', () => {
  it('is eligible when photoPipelineVersion is stale, even though the fresh crawl carries no photo hint and photos already exist', async () => {
    const a = auction()
    const key = 'dga-ag:S26-03-009'
    const { needsPhotoBackfill, todo } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ photoPipelineVersion: 4 })]]),
      artifactVersions: new Map(),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, Array.from({ length: 56 }, (_, i) => `${i}.jpg`)))]]),
    })

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(true)
    expect(todo).toContain(a)
  })

  it('rebuilds every gallery mined before version 11', async () => {
    const a = auction()
    const key = 'dga-ag:S26-03-009'
    const due = async (photos: string[], photoPipelineVersion: number) => (await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ photoPipelineVersion })]]),
      artifactVersions: new Map([[key, artifactVersion('dga-ag', 'S26-03-009')]]),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, photos))]]),
    })).needsPhotoBackfill(a, 'eligibility')

    expect(await due([], 10)).toBe(true)
    expect(await due(['0.jpg'], 10)).toBe(true)
    expect(await due(['0.jpg'], 11)).toBe(false)
  })

  it('is not eligible once photoPipelineVersion matches the target', async () => {
    const a = auction()
    const key = 'dga-ag:S26-03-009'
    const { needsPhotoBackfill, todo } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ photoPipelineVersion: 11 })]]),
      artifactVersions: new Map([[key, artifactVersion('dga-ag', 'S26-03-009')]]),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(false)
    expect(todo).not.toContain(a)
  })

  it('does not widen eligibility for other platforms with the same stale-version-but-already-has-photos shape', async () => {
    const a = auction({ platform: 'zvg-portal', externalId: '42' })
    const key = 'zvg-portal:42'
    const { needsPhotoBackfill, todo } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ platform: 'zvg-portal', externalId: '42', photoPipelineVersion: 1 })]]),
      artifactVersions: new Map([[key, artifactVersion('zvg-portal', '42')]]),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(false)
    expect(todo).not.toContain(a)
  })

  it('rebuilds a list-only gallery whose sources exist only in the stored detail', async () => {
    const a = auction({ platform: 'zvg-portal', externalId: '42' })
    const key = 'zvg-portal:42'
    const due = async (sources: Partial<AuctionFetchState>) => (await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ platform: 'zvg-portal', externalId: '42', photoPipelineVersion: 8, ...sources })]]),
      artifactVersions: new Map([[key, artifactVersion('zvg-portal', '42')]]),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })).needsPhotoBackfill(a, 'eligibility')

    expect(await due({ attachments: [{ kind: 'gutachten', filename: 'g.pdf', proxyUrl: 'https://example.test/g.pdf' }] as AuctionFetchState['attachments'] })).toBe(true)
    expect(await due({ photoUrls: ['https://example.test/front.jpg'] })).toBe(true)
  })

  it('does NOT bypass the source check at the extraction phase — a dga-ag auction enrichOne left without any source must not be treated as having one', async () => {
    // Simulates enrichOne throwing (e.g. a transient detail-fetch failure):
    // `a` stays exactly as the fresh crawl left it — no attachments, no
    // photoUrls — even though this is the stale-version backfill scenario
    // that made the auction eligible in the first place. enrich-worker.ts
    // calls needsPhotoBackfill(a) with no second argument here (the
    // 'extraction' default) to decide whether to actually run photo
    // extraction; treating "dga-ag" alone as a source at this point would
    // let the pipeline mark itself done with zero photos, wiping whatever
    // was previously stored.
    const a = auction()
    const key = 'dga-ag:S26-03-009'
    const { needsPhotoBackfill } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ photoPipelineVersion: 4 })]]),
      artifactVersions: new Map(),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, Array.from({ length: 56 }, (_, i) => `${i}.jpg`)))]]),
    })

    expect(needsPhotoBackfill(a)).toBe(false)
  })
})

describe('prepareEnrichWork needsPhotoBackfill — empty gallery despite known source photos', () => {
  const key = 'bg-alo:11199710'
  const listShape = () => auction({ platform: 'bg-alo', externalId: '11199710' })
  const detailPhotos = ['https://www.alo.bg/user_files/d/dilena/11199710_145312358_big.jpg']
  async function prepare(a: Auction, state: AuctionFetchState, storedPhotos: string[] = []) {
    return await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, state]]),
      artifactVersions: new Map(),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, storedPhotos))]]),
    })
  }

  it('re-enters a gallery marked checked before its detail fetch, from the stored photo URLs', async () => {
    const a = listShape()
    const { needsPhotoBackfill, todo } = await prepare(
      a,
      fetchState({ platform: 'bg-alo', externalId: '11199710', photoUrls: detailPhotos, photoLastAttemptedAt: '2026-08-19T18:30:49.000Z' }),
    )

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(true)
    expect(todo).toContain(a)
  })

  it('re-enters a gallery from a stored photo attachment when photoUrls are absent', async () => {
    const a = listShape()
    const { needsPhotoBackfill, todo } = await prepare(
      a,
      fetchState({
        platform: 'bg-alo',
        externalId: '11199710',
        photoUrls: null,
        attachments: [{
          kind: 'photo',
          label: 'Foto',
          filename: 'gallery.jpg',
          sizeBytes: null,
          fileId: 'gallery-photo',
          proxyUrl: detailPhotos[0]!,
        }],
        photoLastAttemptedAt: '2026-08-19T18:30:49.000Z',
      }),
    )

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(true)
    expect(todo).toContain(a)
    // The worker must use the detail payload (or its fallback copied onto `a`)
    // before running extraction; a stale stored attachment alone is not a
    // source at the extraction phase.
    expect(needsPhotoBackfill(a)).toBe(false)
  })

  it('waits out the cooldown after the last attempt', async () => {
    const a = listShape()
    const { needsPhotoBackfill } = await prepare(
      a,
      fetchState({ platform: 'bg-alo', externalId: '11199710', photoUrls: detailPhotos, photoLastAttemptedAt: new Date().toISOString() }),
    )

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(false)
  })

  it('leaves a gallery alone once it holds photos', async () => {
    const a = listShape()
    const { needsPhotoBackfill } = await prepare(
      a,
      fetchState({ platform: 'bg-alo', externalId: '11199710', photoUrls: detailPhotos }),
      ['0.jpg'],
    )

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(false)
  })

  it('leaves a checked, empty gallery alone when the source lists no photos', async () => {
    const a = listShape()
    const { needsPhotoBackfill } = await prepare(a, fetchState({ platform: 'bg-alo', externalId: '11199710' }))

    expect(needsPhotoBackfill(a, 'eligibility')).toBe(false)
  })
})

describe('prepareEnrichWork needsPhotoBackfill — documents added after the photo check', () => {
  const pdf = (fileId: string, filename: string) => ({
    kind: 'appraisal' as const, label: 'Gutachten', filename, sizeBytes: null, fileId,
    proxyUrl: `https://www.zvg-portal.de/index.php?button=showAnhang&file_id=${fileId}`,
  })
  async function isDue(now: Auction['attachments'], before: Auction['attachments'], state: Partial<AuctionFetchState> = {}, phase?: 'eligibility') {
    const a = auction({ platform: 'zvg-portal', externalId: '13720', attachments: now })
    const { needsPhotoBackfill } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([['zvg-portal:13720', fetchState({ platform: 'zvg-portal', externalId: '13720', attachments: before, ...state })]]),
      artifactVersions: new Map(),
      stored: new Map([['zvg-portal:13720', summarizeRecord(recordWithPhotos(a, ['old.jpg']))]]),
    })
    return needsPhotoBackfill(a, phase)
  }

  it('mines a document that was uploaded later or is only now recognised', async () => {
    expect(await isDue([pdf('1', 'a.pdf'), pdf('2', 'b.pdf')], [pdf('1', 'a.pdf')])).toBe(true)
    expect(await isDue([pdf('1', '8 K 26.pdf')], [pdf('1', '8 K 26')])).toBe(true)
  })

  it('leaves an unchanged document set alone, also when only its links changed', async () => {
    expect(await isDue([pdf('1', 'a.pdf')], [pdf('1', 'a.pdf')])).toBe(false)
    expect(await isDue([pdf('9', 'a.pdf')], [pdf('1', 'a.pdf')])).toBe(false)
  })

  it('retries a failed attempt although the stored documents are up to date by then', async () => {
    const docs = [pdf('1', 'a.pdf')]
    expect(await isDue(docs, docs, { photoFailures: 1 })).toBe(true)
    // The next run starts from the list crawl, which carries no documents.
    expect(await isDue([], docs, { photoFailures: 1 }, 'eligibility')).toBe(true)
    expect(await isDue([], docs, {}, 'eligibility')).toBe(false)
    expect(await isDue(docs, docs, { photoFailures: 3, photoLastAttemptedAt: new Date().toISOString() })).toBe(false)
  })
})

describe('stored auction summaries', () => {
  it('keeps only what eligibility and the EUR fallback need', () => {
    const a = auction({ currency: 'HUF', marketValue: 1_000_000, marketValueEur: 2_500 })
    expect(summarizeRecord(recordWithPhotos(a, ['0.jpg', '1.jpg']))).toEqual({
      hasExtraction: true,
      photoCount: 2,
      marketValue: { currency: 'HUF', marketValue: 1_000_000, marketValueEur: 2_500 },
    })
    expect(summarizeRecord({ ...recordWithPhotos(a, []), auction: { ...a, extraction: null } })).toMatchObject({
      hasExtraction: false,
      photoCount: 0,
    })
  })

  it('folds a streamed read into one summary per auction without materializing the records', async () => {
    const { iterateAuctionRecords } = await import('../auction-record')
    const first = auction({ externalId: '1' })
    const second = auction({ platform: 'zvg-portal', externalId: '2' })
    vi.mocked(iterateAuctionRecords).mockImplementation(async function* () {
      yield recordWithPhotos(first, ['0.jpg'])
      yield recordWithPhotos(second, [])
    })

    const summaries = await readStoredAuctionSummaries('de')

    expect(iterateAuctionRecords).toHaveBeenCalledWith('de')
    expect([...summaries.keys()]).toEqual(['dga-ag:1', 'zvg-portal:2'])
    expect(summaries.get('dga-ag:1')?.photoCount).toBe(1)
  })

  it('reads a scoped retry by key, not as a whole-table map', async () => {
    const { readAuctionRecordsByKeys } = await import('../auction-record')
    const a = auction({ externalId: '7' })
    vi.mocked(readAuctionRecordsByKeys).mockResolvedValue(new Map([['dga-ag:7', { ...recordWithPhotos(a, ['0.jpg']), detailsId: 1 }]]))

    const { result, summaries } = await loadScopedRetryResult([{ platform: 'dga-ag', externalId: '7' }], '2026-10-17T00:00:00.000Z')

    expect(readAuctionRecordsByKeys).toHaveBeenCalledWith([{ platform: 'dga-ag', externalId: '7' }])
    expect(result.auctions).toHaveLength(1)
    expect(result.auctions[0]).toMatchObject({ platform: 'dga-ag', externalId: '7' })
    expect(result.countries).toEqual(['de'])
    expect(result.platformsSucceeded).toEqual([])
    expect(summaries.get('dga-ag:7')?.photoCount).toBe(1)
  })
})

describe('loadScopedRetryResult without stored details', () => {
  it('takes list price and address from the archived crawl snapshot', async () => {
    const identity = auction({ externalId: '8', title: 'Haus' })
    vi.mocked(readAuctionRecordsByKeys).mockResolvedValue(
      new Map([['dga-ag:8', { ...recordWithPhotos({ ...identity, lat: 51, lng: 13 }, []), detailsId: null }]]),
    )
    vi.mocked(readArchivedAuctionSnapshot).mockResolvedValueOnce(
      auction({ externalId: '8', address: 'Hauptstr. 1', startingBid: 1000 }),
    )

    const { result } = await loadScopedRetryResult([{ platform: 'dga-ag', externalId: '8' }], '2026-10-17T00:00:00.000Z')

    expect(result.auctions[0]).toMatchObject({ address: 'Hauptstr. 1', startingBid: 1000, lat: 51, lng: 13 })
  })
})

describe('loadScopedRetryResult without an archived snapshot', () => {
  it('leaves the auction out instead of writing a blank first version', async () => {
    vi.mocked(readAuctionRecordsByKeys).mockResolvedValue(
      new Map([['dga-ag:9', { ...recordWithPhotos(auction({ externalId: '9' }), []), detailsId: null }]]),
    )

    const { result, skipped } = await loadScopedRetryResult([{ platform: 'dga-ag', externalId: '9' }], '2026-10-17T00:00:00.000Z')

    expect(result.auctions).toEqual([])
    expect(skipped).toEqual([{ platform: 'dga-ag', externalId: '9' }])
  })

  it('stops reading snapshots once the run is aborted', async () => {
    vi.mocked(readAuctionRecordsByKeys).mockResolvedValue(
      new Map([['dga-ag:9', { ...recordWithPhotos(auction({ externalId: '9' }), []), detailsId: null }]]),
    )
    const controller = new AbortController()
    controller.abort(new Error('abgebrochen'))

    await expect(loadScopedRetryResult([{ platform: 'dga-ag', externalId: '9' }], '2026-10-17T00:00:00.000Z', controller.signal))
      .rejects.toThrow('abgebrochen')
  })
})

describe('prepareEnrichWork needsDocumentSetCheck', () => {
  const attachment = {
    kind: 'appraisal' as const,
    label: 'Gutachten',
    filename: 'gutachten.pdf',
    sizeBytes: null,
    fileId: 'gutachten',
    proxyUrl: 'https://example.test/gutachten.pdf',
  }

  it('retries a detail-fetched auction whose stored attachments never got an archived document set', async () => {
    // zvg-portal's list crawl carries no attachments; only the stored detail
    // fetch knows the appraisal that is still missing from the archive.
    const a = auction({ platform: 'zvg-portal', externalId: '42' })
    const key = 'zvg-portal:42'
    const { needsDocumentSetCheck, todo } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ platform: 'zvg-portal', externalId: '42', attachments: [attachment], photoPipelineVersion: 11 })]]),
      artifactVersions: new Map(),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })

    expect(needsDocumentSetCheck(a)).toBe(true)
    expect(todo).toContain(a)
  })

  it('leaves a detail-fetched auction without any known attachments alone', async () => {
    const a = auction({ platform: 'zvg-portal', externalId: '42' })
    const key = 'zvg-portal:42'
    const { needsDocumentSetCheck } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ platform: 'zvg-portal', externalId: '42', attachments: [] })]]),
      artifactVersions: new Map(),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })

    expect(needsDocumentSetCheck(a)).toBe(false)
  })

  it('re-archives an empty stored document set once attachments are known', async () => {
    // Earlier runs archived the list shape (no attachments) after a failed
    // detail fetch; that empty set must not count as done for good.
    const a = auction({ platform: 'zvg-portal', externalId: '42' })
    const key = 'zvg-portal:42'
    const { needsDocumentSetCheck } = await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ platform: 'zvg-portal', externalId: '42', attachments: [attachment], photoPipelineVersion: 11 })]]),
      artifactVersions: new Map([[key, artifactVersion('zvg-portal', '42', 0)]]),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })

    expect(needsDocumentSetCheck(a)).toBe(true)
  })

  it('keeps an archived document set, and an empty one without known attachments', async () => {
    const a = auction({ platform: 'zvg-portal', externalId: '42' })
    const key = 'zvg-portal:42'
    const check = async (attachments: typeof attachment[], documentCount: number) => (await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({ platform: 'zvg-portal', externalId: '42', attachments, photoPipelineVersion: 11 })]]),
      artifactVersions: new Map([[key, artifactVersion('zvg-portal', '42', documentCount)]]),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })).needsDocumentSetCheck(a)

    expect(await check([attachment], 1)).toBe(false)
    expect(await check([], 0)).toBe(false)
  })

  it('archives documents the refetch after a parser change found, once', async () => {
    const a = auction({ platform: 'dga-ag', externalId: '42' })
    const key = 'dga-ag:42'
    const check = async (detailFetchedAt: string, found: number) => {
      const { needsDocumentSetCheck } = await prepareEnrichWork({
        opts: {},
        auctions: [a],
        fetchStates: new Map([[key, fetchState({ platform: 'dga-ag', externalId: '42', attachments: [attachment], photoPipelineVersion: 11, detailFetchedAt })]]),
        artifactVersions: new Map([[key, artifactVersion('dga-ag', '42', 1)]]),
        stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
      })
      return needsDocumentSetCheck({ ...a, attachments: Array.from({ length: found }, () => attachment) })
    }

    expect(await check('2026-01-01T00:00:00.000Z', 2)).toBe(true)
    expect(await check('2026-01-01T00:00:00.000Z', 1)).toBe(false)
    expect(await check('2027-01-10T00:00:00.000Z', 2)).toBe(false)
  })
})

describe('prepareEnrichWork upstream updates', () => {
  it('re-checks documents once the source reports a newer state than the last detail fetch saw', async () => {
    // The hourly list crawl already stored the new sourceUpdatedIso, so only
    // the value recorded with the detail fetch can show the update.
    const a = auction({ platform: 'zvg-portal', externalId: '42', sourceUpdatedIso: '2026-10-22T08:00:00.000Z' })
    const key = 'zvg-portal:42'
    const run = async (detailSourceUpdatedIso: string) => (await prepareEnrichWork({
      opts: {},
      auctions: [a],
      fetchStates: new Map([[key, fetchState({
        platform: 'zvg-portal', externalId: '42', photoPipelineVersion: 11,
        sourceUpdatedIso: '2026-10-22T08:00:00.000Z', detailSourceUpdatedIso,
      })]]),
      artifactVersions: new Map([[key, artifactVersion('zvg-portal', '42')]]),
      stored: new Map([[key, summarizeRecord(recordWithPhotos(a, ['0.jpg']))]]),
    })).needsDocumentSetCheck(a)

    expect(await run('2026-10-01T08:00:00.000Z')).toBe(true)
    expect(await run('2026-10-22T08:00:00.000Z')).toBe(false)
  })
})

describe('prepareEnrichWork work order', () => {
  it('rebuilds existing galleries only after everything else', async () => {
    const withPhotos = (externalId: string) => auction({ platform: 'zvg-portal', externalId })
    const rebuild = withPhotos('rebuild')
    const emptyGallery = withPhotos('empty')
    const updated = auction({ platform: 'zvg-portal', externalId: 'updated', sourceUpdatedIso: '2026-10-22T08:00:00.000Z' })
    const brandNew = withPhotos('new')
    const appraisal = { kind: 'appraisal' as const, label: 'Gutachten', filename: 'g.pdf', sizeBytes: null, fileId: 'g', proxyUrl: 'https://example.test/g.pdf' }
    const newDocument = auction({ platform: 'zvg-portal', externalId: 'document', attachments: [appraisal] })
    const all = [rebuild, emptyGallery, updated, newDocument, brandNew]
    const state = (externalId: string, overrides: Partial<AuctionFetchState> = {}) =>
      [`zvg-portal:${externalId}`, fetchState({
        platform: 'zvg-portal', externalId, photoPipelineVersion: 8,
        photoUrls: ['https://example.test/front.jpg'], ...overrides,
      })] as const
    const { todo } = await prepareEnrichWork({
      opts: {},
      auctions: all,
      fetchStates: new Map([state('rebuild'), state('empty'), state('updated', { detailSourceUpdatedIso: '2026-10-01T08:00:00.000Z' }), state('document')]),
      artifactVersions: new Map(all.map((a) => [`zvg-portal:${a.externalId}`, artifactVersion('zvg-portal', a.externalId)])),
      stored: new Map([rebuild, emptyGallery, updated, newDocument].map((a) => [
        `zvg-portal:${a.externalId}`,
        summarizeRecord(recordWithPhotos(a, a === emptyGallery ? [] : ['0.jpg'])),
      ])),
    })

    expect(todo.map((a) => a.externalId).at(-1)).toBe('rebuild')
    expect(todo).toHaveLength(5)
  })
})
