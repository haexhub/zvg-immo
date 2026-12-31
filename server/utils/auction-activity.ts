// What each run currently does with each of its auctions, for the country page
// in /settings. In memory only: a restart ends every run.

export type ActivityStage = 'crawl' | 'llm'
export type ActivityStep = 'detail' | 'documents' | 'reading' | 'llm' | 'photos' | 'saving'
export type ActivityOutcome = 'done' | 'failed' | 'unplanned'
export type ActivityState = ActivityOutcome | 'waiting'

export interface ActivityRef {
  platform: string
  externalId: string
  country: string
  title?: string | null
}

export interface StepDetail {
  title?: string | null
  /** LLM step: the model being asked. */
  model?: string
  /** LLM step: models that turned this auction down before this one. */
  rejections?: number
}

export interface ActiveAuction {
  platform: string
  externalId: string
  title: string | null
  step: ActivityStep
  model: string | null
  rejections: number
  /** When the current step began. */
  since: string
}

export interface AuctionActivity {
  /** Server time, so the time on a step does not depend on the browser clock. */
  now: string
  /** Whether a run of this stage and country is under way. */
  running: boolean
  active: ActiveAuction[]
  /** Requested `platform:externalId` keys a running run knows about. */
  states: Record<string, ActivityState>
}

interface Run {
  stage: ActivityStage
  planned: Map<string, ActivityRef>
  active: Map<string, ActiveAuction>
  finished: Map<string, ActivityOutcome>
  endedAt: number | null
}

const runs = new Set<Run>()
/** How long an ended run still answers for the auctions it finished, so that a
 *  row not yet reloaded does not lose its outcome. */
const KEEP_ENDED_MS = 10 * 60_000

function prune(): void {
  for (const run of runs) {
    if (run.endedAt != null && Date.now() - run.endedAt > KEEP_ENDED_MS) runs.delete(run)
  }
}
const keyOf = (ref: { platform: string; externalId: string }) => `${ref.platform}:${ref.externalId}`

export function trackAuctions(stage: ActivityStage, refs: readonly ActivityRef[]) {
  prune()
  const run: Run = {
    stage,
    planned: new Map(refs.map((ref) => [keyOf(ref), ref])),
    active: new Map(),
    finished: new Map(),
    endedAt: null,
  }
  runs.add(run)
  return {
    step(ref: ActivityRef, step: ActivityStep, detail: StepDetail = {}): void {
      const key = keyOf(ref)
      run.finished.delete(key)
      run.active.set(key, {
        platform: ref.platform,
        externalId: ref.externalId,
        title: detail.title ?? run.active.get(key)?.title ?? ref.title ?? null,
        step,
        model: detail.model ?? null,
        rejections: detail.rejections ?? 0,
        since: new Date().toISOString(),
      })
    },
    finish(ref: ActivityRef, outcome: ActivityOutcome): void {
      run.active.delete(keyOf(ref))
      run.finished.set(keyOf(ref), outcome)
    },
    /** Back to waiting: the run comes to this auction again. */
    defer(ref: ActivityRef): void {
      run.active.delete(keyOf(ref))
    },
    end(): void {
      run.endedAt = Date.now()
      run.active.clear()
      for (const key of run.planned.keys()) {
        if (!run.finished.has(key)) run.planned.delete(key)
      }
    },
  }
}

export type AuctionTracker = ReturnType<typeof trackAuctions>

/** Countries a run of this stage has an auction of in work right now. */
export function activeCountries(stage: ActivityStage): Set<string> {
  const countries = new Set<string>()
  for (const run of runs) {
    if (run.stage !== stage) continue
    for (const key of run.active.keys()) {
      const country = run.planned.get(key)?.country
      if (country) countries.add(country)
    }
  }
  return countries
}

export function readAuctionActivity(country: string, stage: ActivityStage, keys: readonly string[] = []): AuctionActivity {
  prune()
  // One entry per auction: an aborted run can still be on one a newer run took.
  const active = new Map<string, ActiveAuction>()
  const best = new Map<string, { state: ActivityState; rank: number }>()
  let running = false
  for (const run of runs) {
    if (run.stage !== stage) continue
    const live = run.endedAt == null
    if (live && !running) running = [...run.planned.values()].some((ref) => ref.country === country)
    for (const [key, item] of run.active) {
      if (run.planned.get(key)?.country !== country) continue
      if (!active.has(key) || active.get(key)!.since < item.since) active.set(key, item)
    }
    for (const key of keys) {
      if (run.active.has(key) || run.planned.get(key)?.country !== country) continue
      const state = run.finished.get(key) ?? 'waiting'
      // A live run says more than an ended one, and a finished outcome more
      // than another run still having the auction ahead.
      const rank = state === 'unplanned' ? 1 : !live ? 2 : state === 'waiting' ? 3 : 4
      if (rank > (best.get(key)?.rank ?? 0)) best.set(key, { state, rank })
    }
  }
  const states: Record<string, ActivityState> = {}
  for (const [key, { state }] of best) if (!active.has(key)) states[key] = state
  return {
    now: new Date().toISOString(),
    running,
    active: [...active.values()].sort((a, b) => a.since.localeCompare(b.since)),
    states,
  }
}
