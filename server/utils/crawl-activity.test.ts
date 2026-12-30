import { describe, expect, it } from 'vitest'
import { readCrawlActivity, trackCrawl } from './crawl-activity'

describe('crawl activity', () => {
  it('lets a running run win over a queued one and forgets ended runs', () => {
    const running = trackCrawl(['fr'])
    const queued = trackCrawl(['fr', 'gr'])
    running.start()
    expect(readCrawlActivity()).toEqual({ fr: 'running', gr: 'queued' })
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
})
