import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Auction, AuctionExtraction } from '~/types/auction'
import type { AuctionFetchState } from '../auction-fetch-state'
import { extractDocumentPhotos } from '../extract/document-images'
import { downloadNativeImages } from '../extract/native-images'
import { archivePhotoBlob } from '../raw-archive'
import { processEnrichPhotos, type EnrichPhotoOutcome } from './enrich-photos'

vi.mock('../extract/native-images', () => ({ downloadNativeImages: vi.fn() }))
vi.mock('../extract/document-images', () => ({ extractDocumentPhotos: vi.fn() }))
vi.mock('../image-storage', async (importOriginal) => ({
  ...await importOriginal<typeof import('../image-storage')>(),
  imagesBucketConfigured: vi.fn(() => false),
  uploadImage: vi.fn(),
}))
vi.mock('../raw-archive', () => ({ archivePhotoBlob: vi.fn() }))

afterEach(() => vi.clearAllMocks())

const listing = {
  platform: 'test-platform',
  country: 'de',
  region: 'Berlin',
  externalId: '42',
  attachments: [],
  photoUrls: ['https://example.test/front.gif'],
} as unknown as Auction

const ctx = {
  at: '2026-10-01T10:00:00.000Z',
  scopedForce: false,
  needsPhotoBackfill: () => true,
  nativePhotoUrls: (a: Auction) => a.photoUrls ?? [],
  targetPhotoPipelineVersion: () => 4,
}

describe('processEnrichPhotos', () => {
  it('mirrors the whole gallery of a source, not only the first dozen', async () => {
    vi.mocked(downloadNativeImages).mockResolvedValue([])

    await processEnrichPhotos(listing, undefined, undefined, {
      platform: 'test-platform', country: 'de', region: 'Berlin', externalId: '42', caseNumber: null, authority: null,
    }, ctx)

    expect(downloadNativeImages).toHaveBeenCalledWith(
      ['https://example.test/front.gif'], expect.objectContaining({ maxImages: 60 }),
    )
  })

  it('reports a downloaded file of unknown image type instead of archiving it as an image', async () => {
    vi.mocked(downloadNativeImages).mockResolvedValue(['front.gif'])

    const outcome = await processEnrichPhotos(listing, undefined, undefined, {
      platform: 'test-platform', country: 'de', region: 'Berlin', externalId: '42', caseNumber: null, authority: null,
    }, ctx)

    expect(archivePhotoBlob).not.toHaveBeenCalled()
    expect(outcome.error).toContain('unbekannter Bildtyp: front.gif')
    expect(outcome.photoState).toMatchObject({ photoFailures: 1, photosCheckedAt: null, photoAttempted: true })
  })

  it('lets documents fall back to page crops only without a gallery of the source', async () => {
    const identity = { platform: 'test-platform', country: 'de', region: 'Berlin', externalId: '42', caseNumber: null, authority: null }
    const attachments = [{ kind: 'brochure', filename: 'expose.pdf', proxyUrl: 'https://example.test/expose.pdf' }]
    vi.mocked(downloadNativeImages).mockRejectedValue(new Error('image host down'))
    vi.mocked(extractDocumentPhotos).mockResolvedValue([])

    await processEnrichPhotos({ ...listing, attachments } as Auction, undefined, undefined, identity, ctx)
    await processEnrichPhotos({ ...listing, attachments, photoUrls: [] } as Auction, undefined, undefined, identity, ctx)

    expect(vi.mocked(extractDocumentPhotos).mock.calls.map(([, opts]) => opts.cropPages)).toEqual([false, true])
  })

  describe('version rebuild of an existing gallery', () => {
    const identity = { platform: 'test-platform', country: 'de', region: 'Berlin', externalId: '42', caseNumber: null, authority: null }
    const prior = { photos: ['a.jpg', 'b.jpg'].map((file) => ({ file, category: 'sonstiges', caption: null, isPropertyPhoto: true })) } as unknown as AuctionExtraction
    const state = { photoPipelineVersion: 3, photoFailures: 0 } as AuctionFetchState
    const files = (outcome: EnrichPhotoOutcome) => outcome.curatedPhotos?.map((p) => p.file)

    it('keeps the set and stays due when a fetch failed and the gallery would shrink', async () => {
      vi.mocked(downloadNativeImages).mockImplementation(async (_urls, opts) => {
        opts.onFetchFailure?.()
        return []
      })

      const outcome = await processEnrichPhotos(listing, prior, state, identity, ctx)

      expect(files(outcome)).toEqual(['a.jpg', 'b.jpg'])
      expect(outcome.photoState).toMatchObject({ photoFailures: 1, photoPipelineVersion: 3 })
    })

    it('empties the gallery when every source answered and held no photo', async () => {
      vi.mocked(downloadNativeImages).mockResolvedValue([])

      const outcome = await processEnrichPhotos(listing, prior, state, identity, ctx)

      expect(files(outcome)).toBeUndefined()
      expect(outcome.photoState).toMatchObject({ photoFailures: 0, photoPipelineVersion: 4 })
    })
  })
})
