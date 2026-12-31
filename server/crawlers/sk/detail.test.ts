import { describe, expect, it } from 'vitest'
import type { Auction } from '~/types/auction'
import { applySkDocument } from './detail'

const auction = () => ({ address: null, startingBid: null, title: 'Nehnuteľnosť' }) as Auction

describe('applySkDocument', () => {
  it('sets the address and the lowest bid', () => {
    const a = auction()
    applySkDocument(a, 'obec Smolník, okres Gelnica\nNajnižšie podanie: 9.464,00 €')
    expect(a).toMatchObject({ address: 'Smolník, okres Gelnica', startingBid: 9464 })
  })

  it('leaves both empty when the document states neither', () => {
    const a = auction()
    applySkDocument(a, 'Obchodné meno')
    expect(a).toMatchObject({ address: null, startingBid: null })
  })
})
