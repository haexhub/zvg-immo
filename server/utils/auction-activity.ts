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
  active: ActiveAuction[]
  /** Requested `platform:externalId` keys a running run knows about. */
  states: Record<string, ActivityState>
}

interface Run {
  stage: ActivityStage
  planned: Map<string, ActivityRef>
  active: Map<string, ActiveAuction>
  finished: Map<string, ActivityOutcome>
}

const runs = new Set<Run>()
const keyOf = (ref: { platform: string; externalId: string }) => `${ref.platform}:${ref.externalId}`

export function trackAuctions(stage: ActivityStage, refs: readonly ActivityRef[]) {
  const run: Run = {
    stage,
    planned: new Map(refs.map((ref) => [keyOf(ref), ref])),
    active: new Map(),
    finished: new Map(),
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
    end(): void {
      runs.delete(run)
    },
  }
}

export type AuctionTracker = ReturnType<typeof trackAuctions>

export function readAuctionActivity(country: string, stage: ActivityStage, keys: readonly string[] = []): AuctionActivity {
  const active: ActiveAuction[] = []
  const states: Record<string, ActivityState> = {}
  // Several runs can know one auction: a finished outcome says more than
  // another run still having it ahead.
  const rank: Record<ActivityState, number> = { done: 3, failed: 3, waiting: 2, unplanned: 1 }
  for (const run of runs) {
    if (run.stage !== stage) continue
    for (const [key, item] of run.active) {
      if (run.planned.get(key)?.country === country) active.push(item)
    }
    for (const key of keys) {
      if (run.active.has(key) || run.planned.get(key)?.country !== country) continue
      const state = run.finished.get(key) ?? 'waiting'
      if (!states[key] || rank[state] > rank[states[key]]) states[key] = state
    }
  }
  for (const item of active) delete states[keyOf(item)]
  active.sort((a, b) => a.since.localeCompare(b.since))
  return { active, states }
}
