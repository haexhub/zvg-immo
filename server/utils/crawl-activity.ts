// Which countries a crawl run still has to work on, for the country table in
// /settings. In memory only: a restart ends every run.

export type CrawlActivity = 'running' | 'queued'

interface Run {
  /** One entry per open unit of work, so a country can appear several times. */
  countries: string[]
  running: boolean
}

const runs = new Set<Run>()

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
  for (const { countries, running } of runs) {
    for (const country of countries) {
      if (running) out[country] = 'running'
      else out[country] ??= 'queued'
    }
  }
  return out
}
