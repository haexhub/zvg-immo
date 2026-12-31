// Which countries a crawl run still has to work on, for the country table in
// /settings. In memory only: a restart ends every run.

import { activeCountries } from './auction-activity'

/** running: worked on right now. waiting: part of a running run, not its turn.
 *  queued: its run has not started. */
export type CrawlActivity = 'running' | 'waiting' | 'queued'

interface Run {
  /** One entry per open unit of work, so a country can appear several times. */
  countries: string[]
  running: boolean
}

const runs = new Set<Run>()
/** Regions being crawled right now, one entry each. */
const busy: { country: string }[] = []

/** Marks a country as worked on until the returned function is called. */
export function markCountryBusy(country: string): () => void {
  const entry = { country }
  busy.push(entry)
  return () => {
    const index = busy.indexOf(entry)
    if (index >= 0) busy.splice(index, 1)
  }
}

export function trackCrawl(countries: string[]) {
  const run: Run = { countries: [...countries], running: false }
  runs.add(run)
  return {
    start(scope?: string[]): void {
      run.running = true
      if (scope) run.countries = [...scope]
    },
    finished(country: string): void {
      const index = run.countries.indexOf(country)
      if (index >= 0) run.countries.splice(index, 1)
    },
    end(): void {
      runs.delete(run)
    },
  }
}

export function readCrawlActivity(): Record<string, CrawlActivity> {
  const out: Record<string, CrawlActivity> = {}
  const working = activeCountries('crawl')
  for (const { country } of busy) working.add(country)
  for (const { countries, running } of runs) {
    // A run left with one country has no other turn to wait for: whatever it
    // does (also preparing and saving) is that country's.
    const only = new Set(countries).size === 1
    for (const country of countries) {
      if (!running) out[country] ??= 'queued'
      else if (only || working.has(country)) out[country] = 'running'
      else if (out[country] !== 'running') out[country] = 'waiting'
    }
  }
  return out
}
