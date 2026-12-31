import { describe, expect, it } from 'vitest'
import { trackAuctions } from './auction-activity'
import { markCountryBusy, readCrawlActivity, trackCrawl } from './crawl-activity'

describe('crawl activity', () => {
  it('lets a running run win over a queued one and forgets ended runs', () => {
    const running = trackCrawl(['fr'])
    const queued = trackCrawl(['fr', 'gr'])
    running.start()
    const release = markCountryBusy('fr')
    expect(readCrawlActivity()).toEqual({ fr: 'running', gr: 'queued' })
    release()
    running.end()
    expect(readCrawlActivity()).toEqual({ fr: 'queued', gr: 'queued' })
    queued.end()
    expect(readCrawlActivity()).toEqual({})
  })

  it('keeps a country until its last region is finished', () => {
    const run = trackCrawl(['de', 'de'])
    run.start()
    run.finished('de')
    expect(readCrawlActivity()).toEqual({ de: 'running' })
    run.finished('de')
    expect(readCrawlActivity()).toEqual({})
    run.end()
  })

  it('takes the scope known at start over the one known when queued', () => {
    const run = trackCrawl(['de'])
    run.start(['fr'])
    expect(readCrawlActivity()).toEqual({ fr: 'running' })
    run.end()
  })

  it('shows the only country of a run as running, whatever another run does', () => {
    const single = trackCrawl(['de'])
    const many = trackCrawl(['de', 'it'])
    single.start()
    many.start()
    expect(readCrawlActivity()).toEqual({ de: 'running', it: 'waiting' })
    single.end()
    many.end()
  })

  it('shows a country of a running run as waiting until something of it is worked on', () => {
    const run = trackCrawl(['de', 'it'])
    run.start()
    expect(readCrawlActivity()).toEqual({ de: 'waiting', it: 'waiting' })

    const first = markCountryBusy('de')
    const second = markCountryBusy('de')
    first()
    first()
    expect(readCrawlActivity()).toEqual({ de: 'running', it: 'waiting' })
    second()

    const auctions = trackAuctions('crawl', [{ platform: 'agi', externalId: '1', country: 'it' }])
    auctions.step({ platform: 'agi', externalId: '1', country: 'it' }, 'photos')
    expect(readCrawlActivity()).toEqual({ de: 'waiting', it: 'running' })
    auctions.end()
    expect(readCrawlActivity()).toEqual({ de: 'waiting', it: 'waiting' })
    run.end()
  })
})
