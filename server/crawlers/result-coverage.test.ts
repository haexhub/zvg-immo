import { describe, expect, it } from 'vitest'
import { platforms } from './registry'

/** Surveyed but unclear (docs/plans/2026-12-31-auction-result-sources.md).
 *  Entries are only ever removed. */
const UNCHECKED = new Set<string>([
  'biddit',
  'pl-komornik',
  'ca-ontariotaxsales',
  'bg-zapori',
])

describe('auction result coverage', () => {
  it.each(platforms.map((p) => [p.id, p] as const))('%s reads results or says why not', (id, p) => {
    const covered = Boolean(p.fetchResult || p.resultsUnavailable)
    expect(covered).toBe(!UNCHECKED.has(id))
  })

  // Lower the number with every platform taken off the list.
  it('does not let the unchecked list grow', () => {
    expect(UNCHECKED.size).toBeLessThanOrEqual(4)
  })

  it('lists only registered platforms as unchecked', () => {
    const ids = new Set(platforms.map((p) => p.id))
    expect([...UNCHECKED].filter((id) => !ids.has(id))).toEqual([])
  })
})
