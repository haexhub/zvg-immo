// Pure helpers behind the processing status shown under /settings. Kept free
// of Vue so the rules can be unit tested.
import type { StatusBucket, StatusCounts } from '~/composables/settings/useSettingsStatusOverview'
import type { OsmImportCountryStatus } from '~/server/utils/osm-status'
import { CONTENT_TARGET_LANGS, isPassthroughLanguage, type ContentTargetLang } from './content-language'
import { OSM_ATTACH_RUN_LIMIT, TRANSLATION_RUN_LIMIT } from './run-limits'

export const STATUS_BUCKETS = ['done', 'pending', 'open', 'error'] as const satisfies readonly StatusBucket[]
export const STATUS_STAGES = ['crawl', 'llm', 'translation', 'osm'] as const
export type StatusStage = typeof STATUS_STAGES[number]

/** One selectable step of a country; translation exists once per target language. */
export interface StageSelection {
  stage: StatusStage
  lang?: ContentTargetLang
}

export interface CountrySelection extends StageSelection {
  /** Null when the address names none: the caller then picks the most urgent one. */
  bucket: StatusBucket | null
}

export const EMPTY_COUNTS: StatusCounts = { done: 0, open: 0, error: 0, pending: 0, total: 0 }

export function statusShare(counts: StatusCounts, bucket: StatusBucket): number {
  const total = STATUS_BUCKETS.reduce((sum, key) => sum + counts[key], 0)
  return total === 0 ? 0 : (counts[bucket] / total) * 100
}

export function sumCounts(list: StatusCounts[]): StatusCounts {
  return list.reduce((sum, counts) => ({
    done: sum.done + counts.done,
    open: sum.open + counts.open,
    error: sum.error + counts.error,
    pending: sum.pending + counts.pending,
    total: sum.total + counts.total,
  }), EMPTY_COUNTS)
}

export function osmCounts(osm: OsmImportCountryStatus | undefined): StatusCounts {
  if (!osm) return EMPTY_COUNTS
  return { done: osm.attachedAuctions, open: osm.openAuctions, error: 0, pending: 0, total: osm.auctionTotal }
}

/** What an admin most likely came for: failures, then open work, then the rest. */
export function mostUrgentBucket(counts: StatusCounts): StatusBucket {
  return (['error', 'open', 'pending'] as const).find((bucket) => counts[bucket] > 0) ?? 'done'
}

/** Filter order: what needs attention first. OSM data is attached in one go, so it is never
 *  pending, and a country without imported data is open work rather than a failure. */
export function stageBuckets(stage: StatusStage): StatusBucket[] {
  return stage === 'osm' ? ['open', 'done'] : ['error', 'open', 'pending', 'done']
}

/** Auctions one run of a bulk action handles at most; null = all of them.
 *  Retrying failed extractions ignores the LLM budget, open ones do not. */
export function runLimit(stage: StatusStage, bucket: 'open' | 'error', llmMaxPerRun: number): number | null {
  if (stage === 'translation') return TRANSLATION_RUN_LIMIT
  if (stage === 'osm') return bucket === 'open' ? OSM_ATTACH_RUN_LIMIT : null
  return stage === 'llm' && bucket === 'open' ? llmMaxPerRun : null
}

export function translationLanguages(country: string): ContentTargetLang[] {
  return CONTENT_TARGET_LANGS.filter((lang) => !isPassthroughLanguage(country, lang))
}

export function countryStages(country: string): StageSelection[] {
  return STATUS_STAGES.flatMap((stage): StageSelection[] => (
    stage === 'translation' ? translationLanguages(country).map((lang) => ({ stage, lang })) : [{ stage }]
  ))
}

/** Reads the selection from the address; anything unknown falls back to the first step. */
export function parseCountrySelection(query: Record<string, unknown>, country: string): CountrySelection {
  const stages = countryStages(country)
  const match = stages.find((item) => item.stage === query.stage && (item.lang === undefined || item.lang === query.lang))
    ?? stages.find((item) => item.stage === query.stage)
    ?? stages[0]!
  const bucket = stageBuckets(match.stage).find((candidate) => candidate === query.status) ?? null
  return { ...match, bucket }
}

export function countrySelectionQuery(selection: StageSelection & { bucket?: StatusBucket | null }): Record<string, string> {
  return {
    stage: selection.stage,
    ...(selection.lang ? { lang: selection.lang } : {}),
    ...(selection.bucket ? { status: selection.bucket } : {}),
  }
}
