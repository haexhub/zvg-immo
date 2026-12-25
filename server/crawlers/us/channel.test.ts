import { describe, expect, it } from 'vitest'
import { hasNoPublicListings } from './channel'

describe('hasNoPublicListings', () => {
  it('accepts empty and password-protected storefronts', () => {
    expect(hasNoPublicListings('<p>No auctions are currently scheduled.</p>')).toBe(true)
    expect(hasNoPublicListings('<h4><a>\n Authentication Required\n</a></h4>')).toBe(true)
  })

  it('rejects any other page without a grid', () => {
    expect(hasNoPublicListings('<h1>Cameron County Sheriff</h1>')).toBe(false)
  })
})
