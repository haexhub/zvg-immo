import { describe, expect, it } from 'vitest'
import { runProgress, SETTINGS_RUNS } from './settings-runs'

const run = (key: string) => SETTINGS_RUNS.find((item) => item.key === key)!

describe('runProgress', () => {
  it('counts regions first and auctions once archiving started', () => {
    expect(runProgress(run('enrich'), { regionsDone: 3, regionsTotal: 12, archivedDone: 0, archivedTotal: 0 })).toEqual({ done: 3, total: 12, percent: 25 })
    expect(runProgress(run('enrich'), { regionsDone: 12, regionsTotal: 12, archivedDone: 1, archivedTotal: 4 })).toEqual({ done: 1, total: 4, percent: 25 })
  })

  it('counts skipped candidates as handled', () => {
    expect(runProgress(run('reprocess'), { candidatesTotal: 10, processed: 2, skipped: 3 })?.percent).toBe(50)
  })

  it('leaves auctions without coordinates out of the location assessment count', () => {
    expect(runProgress(run('externalEnrichment'), { total: 40, processed: 10, skippedMissingCoordinates: 123 })).toEqual({ done: 10, total: 40, percent: 25 })
  })

  it('shows no bar without a total or without progress', () => {
    expect(runProgress(run('reprocess'), { candidatesTotal: 0 })).toBeNull()
    expect(runProgress(run('reprocess'), null)).toBeNull()
    expect(runProgress(run('offloadImages'), { uploaded: 3 })).toBeNull()
  })
})
