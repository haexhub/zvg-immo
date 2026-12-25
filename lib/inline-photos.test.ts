import { describe, expect, it } from 'vitest'
import type { Auction } from '~/types/auction'
import { dropInlinePhotos, withoutInlinePhotos } from './inline-photos'

const INLINE = 'data:image/jpeg;base64,/9j/AAAA'
const LINKED = 'https://example.org/a.jpg'

describe('inline photos', () => {
  it('keeps linked photos and removes embedded ones', () => {
    expect(withoutInlinePhotos([INLINE, LINKED])).toEqual([LINKED])
    expect(withoutInlinePhotos([INLINE])).toBeNull()
  })

  it('leaves unknown and empty lists as they are', () => {
    expect(withoutInlinePhotos(undefined)).toBeNull()
    expect(withoutInlinePhotos([])).toEqual([])
  })

  it('releases embedded photos but keeps the photo count', () => {
    const auction = { photoUrls: [INLINE], photoCount: 1 } as Auction
    dropInlinePhotos(auction)
    expect(auction.photoUrls).toBeUndefined()
    expect(auction.photoCount).toBe(1)
  })
})
