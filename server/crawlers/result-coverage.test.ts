import { describe, expect, it } from 'vitest'
import { platforms } from './registry'

/** Not yet surveyed for results. Entries are only ever removed. */
const UNCHECKED = new Set<string>([
  'zvg-portal',
  'boe',
  'zvbawu',
  'mv-zvgcom',
  'at-edikte',
  'biddit',
  'agi',
  'pl-komornik',
  'cz-portaldrazeb',
  'hu-mnv',
  'ba-pravosudje',
  'se-kronofogden',
  'fi-huutokaupat',
  'dk-tvangsauktioner',
  'fr-licitor',
  'fr-avoventes',
  'is-syslumenn',
  'ca-ontariotaxsales',
  'ee-oksjonikeskus',
  'pt-eleiloes',
  'si-sodnedrazbe',
  'gr-eauction24',
  'gb-auctionhouse',
  'us-bid4assets',
  'bg-zapori',
  'dga-ag',
  'kip',
  'bima',
  'bg-bulgarianhouse',
  'bg-alo',
  'bg-bcpea',
])

describe('auction result coverage', () => {
  it.each(platforms.map((p) => [p.id, p] as const))('%s reads results or says why not', (id, p) => {
    const covered = Boolean(p.fetchResult || p.resultsUnavailable)
    expect(covered).toBe(!UNCHECKED.has(id))
  })

  // Lower the number with every platform taken off the list.
  it('does not let the unchecked list grow', () => {
    expect(UNCHECKED.size).toBeLessThanOrEqual(31)
  })

  it('lists only registered platforms as unchecked', () => {
    const ids = new Set(platforms.map((p) => p.id))
    expect([...UNCHECKED].filter((id) => !ids.has(id))).toEqual([])
  })
})
