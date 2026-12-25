import type { Auction, AuctionExtraction } from '~/types/auction'
import { extractByRules } from './rules'
import type { MergeInputFields } from './merge-llm-result'

type LlmOwnedFields = Omit<MergeInputFields, 'propertyType' | 'landAreaSqm' | 'livingAreaSqm' | 'rooms' | 'units' | 'securityDeposit'>

/** The extraction-owned fields only an LLM pass produces. Carried forward
 *  from the prior entry into a merge base that gets no LLM result. */
export function priorLlmFields(priorEntry: AuctionExtraction | undefined): LlmOwnedFields {
  return {
    biddingNotes: priorEntry?.biddingNotes,
    condition: priorEntry?.condition,
    features: priorEntry?.features,
    bedrooms: priorEntry?.bedrooms,
    bathrooms: priorEntry?.bathrooms,
    floor: priorEntry?.floor,
    bathroomHasTub: priorEntry?.bathroomHasTub,
    bathroomHasShower: priorEntry?.bathroomHasShower,
    heating: priorEntry?.heating,
    // Only when known: the text rules find a construction year as well.
    ...(priorEntry?.yearBuilt != null ? { yearBuilt: priorEntry.yearBuilt } : {}),
    lastRenovationYear: priorEntry?.lastRenovationYear,
    renovationNotes: priorEntry?.renovationNotes,
    insights: priorEntry?.insights,
    planningNotes: priorEntry?.planningNotes,
    documentSummary: priorEntry?.documentSummary,
    marketValueEur: priorEntry?.marketValueEur,
    marketValueText: priorEntry?.marketValueText,
  }
}

/** Builds the deterministic merge base shared by sync and batch reprocessing.
 *  With a changed document set the prior LLM values are left out, since the
 *  LLM result about to be merged replaces them; a caller that ends up with
 *  no LLM result re-adds them through priorLlmFields. */
export function buildReprocessFields(
  auction: Auction,
  priorEntry: AuctionExtraction | undefined,
  documentSetChanged: boolean,
): MergeInputFields {
  const rules = extractByRules({ title: auction.title, description: auction.description })
  return {
    propertyType: rules.propertyType,
    landAreaSqm: auction.sourceLandAreaSqm ?? rules.landAreaSqm,
    livingAreaSqm: auction.sourceLivingAreaSqm ?? rules.livingAreaSqm,
    rooms: auction.sourceRooms ?? rules.rooms,
    units: rules.units,
    securityDeposit: auction.sourceSecurityDeposit ?? rules.securityDeposit,
    yearBuilt: rules.yearBuilt,
    ...priorLlmFields(documentSetChanged ? undefined : priorEntry),
  }
}

type SizeField = 'landAreaSqm' | 'livingAreaSqm' | 'rooms'
const SOURCE_FIELDS = {
  landAreaSqm: 'sourceLandAreaSqm',
  livingAreaSqm: 'sourceLivingAreaSqm',
  rooms: 'sourceRooms',
} as const satisfies Record<SizeField, keyof Auction>

/** Brings areas, rooms and year built of an existing extraction up to date with what the
 *  crawler and the text rules find now, so a parser fix also reaches auctions
 *  the LLM has already analyzed. Only fills missing values, or replaces one
 *  that was copied from `previous`' source field when that field has changed.
 *  Rooms come only from the source field: a missing one may mean the LLM
 *  refuted the rules' value. */
export function refreshExtractionSizes(
  auction: Auction,
  extraction: AuctionExtraction,
  previous?: Auction,
): AuctionExtraction {
  const kept = (field: SizeField): number | null => {
    const value = extraction[field] ?? null
    const source = SOURCE_FIELDS[field]
    const copied = value != null && value === previous?.[source]
    return copied && value !== auction[source] ? null : value
  }
  const land = kept('landAreaSqm')
  const living = kept('livingAreaSqm')
  const rules = land == null || living == null || extraction.yearBuilt == null
    ? extractByRules({ title: auction.title, description: auction.description })
    : null
  const landAreaSqm = land ?? auction.sourceLandAreaSqm ?? rules?.landAreaSqm ?? null
  const livingAreaSqm = living ?? auction.sourceLivingAreaSqm ?? rules?.livingAreaSqm ?? null
  const rooms = kept('rooms') ?? auction.sourceRooms ?? null
  const yearBuilt = extraction.yearBuilt ?? rules?.yearBuilt ?? null
  if (
    landAreaSqm === (extraction.landAreaSqm ?? null) &&
    livingAreaSqm === (extraction.livingAreaSqm ?? null) &&
    rooms === (extraction.rooms ?? null) &&
    yearBuilt === (extraction.yearBuilt ?? null)
  ) return extraction
  const hasType = extraction.propertyType != null && extraction.propertyType !== 'sonstiges'
  const hasArea = landAreaSqm != null || livingAreaSqm != null
  return { ...extraction, landAreaSqm, livingAreaSqm, rooms, yearBuilt, confidence: hasType && hasArea ? 'high' : 'low' }
}
