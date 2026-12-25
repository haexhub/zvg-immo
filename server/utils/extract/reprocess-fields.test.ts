import { describe, expect, it } from 'vitest'
import type { Auction, AuctionExtraction } from '~/types/auction'
import { refreshExtractionSizes } from './reprocess-fields'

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

describe('refreshExtractionSizes', () => {
  it('fills missing values from the source fields and the text', () => {
    const filled = refreshExtractionSizes(
      auction({ sourceLandAreaSqm: 422, sourceRooms: 5, description: 'Wohnfläche 130 m²' }),
      extraction(),
    )
    expect(filled).toMatchObject({ landAreaSqm: 422, livingAreaSqm: 130, rooms: 5, confidence: 'high', source: 'llm' })
  })

  it('keeps every value the extraction already has', () => {
    const prior = extraction({ landAreaSqm: 500, livingAreaSqm: 140, rooms: 6 })
    expect(refreshExtractionSizes(auction({ sourceLandAreaSqm: 422, sourceLivingAreaSqm: 130, sourceRooms: 5 }), prior)).toBe(prior)
  })

  it('adds a year built the text states, but keeps a known one', () => {
    const text = auction({ description: 'Baujahr 1965' })
    expect(refreshExtractionSizes(text, extraction()).yearBuilt).toBe(1965)
    const prior = extraction({ yearBuilt: 1970 })
    expect(refreshExtractionSizes(text, prior)).toBe(prior)
  })

  it('does not bring back a room count that exists only in the text', () => {
    const prior = extraction()
    expect(refreshExtractionSizes(auction({ description: '4 Zimmer' }), prior)).toBe(prior)
  })

  it('replaces a value copied from a source field the parser now reads differently', () => {
    const prior = extraction({ livingAreaSqm: 8404, confidence: 'high' })
    expect(refreshExtractionSizes(
      auction({ sourceLivingAreaSqm: null, sourceLandAreaSqm: 8404 }),
      prior,
      auction({ sourceLivingAreaSqm: 8404 }),
    )).toMatchObject({ livingAreaSqm: null, landAreaSqm: 8404 })
  })

  it('keeps a value that did not come from the old source field', () => {
    const prior = extraction({ livingAreaSqm: 120, landAreaSqm: 500, rooms: 4 })
    expect(refreshExtractionSizes(
      auction({ sourceLivingAreaSqm: 90 }),
      prior,
      auction({ sourceLivingAreaSqm: 80 }),
    )).toBe(prior)
  })
})
