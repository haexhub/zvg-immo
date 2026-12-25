import { describe, expect, it } from 'vitest'
import type { Auction, AuctionExtraction } from '~/types/auction'
import { fillExtractionGaps } from './reprocess-fields'

function auction(overrides: Partial<Auction> = {}): Auction {
  return { title: 'Einfamilienhaus', description: null, ...overrides } as Auction
}

function extraction(overrides: Partial<AuctionExtraction> = {}): AuctionExtraction {
  return {
    propertyType: 'einfamilienhaus',
    landAreaSqm: null,
    livingAreaSqm: null,
    rooms: null,
    units: null,
    source: 'llm',
    confidence: 'low',
    at: '2026-12-01T00:00:00.000Z',
    llmAnalyzedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  } as AuctionExtraction
}

describe('fillExtractionGaps', () => {
  it('fills missing values from the source fields and the text', () => {
    const filled = fillExtractionGaps(
      auction({ sourceLandAreaSqm: 422, sourceRooms: 5, description: 'Wohnfläche 130 m²' }),
      extraction(),
    )
    expect(filled).toMatchObject({ landAreaSqm: 422, livingAreaSqm: 130, rooms: 5, confidence: 'high', source: 'llm' })
  })

  it('keeps every value the extraction already has', () => {
    const prior = extraction({ landAreaSqm: 500, livingAreaSqm: 140, rooms: 6 })
    expect(fillExtractionGaps(auction({ sourceLandAreaSqm: 422, sourceLivingAreaSqm: 130, sourceRooms: 5 }), prior)).toBe(prior)
  })

  it('does not bring back a room count that exists only in the text', () => {
    const prior = extraction()
    expect(fillExtractionGaps(auction({ description: '4 Zimmer' }), prior)).toBe(prior)
  })
})
