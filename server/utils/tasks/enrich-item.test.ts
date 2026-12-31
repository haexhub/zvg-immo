import { describe, expect, it } from 'vitest'
import type { PlatformCrawler } from '~/server/crawlers/types'
import { enrichWorkers } from './enrich-item'

const byPlatform = new Map([
  ['slow', { enrichSerially: true }],
  ['fast', {}],
] as [string, PlatformCrawler][])
const todo = (...platforms: string[]) => platforms.map((platform) => ({ platform }))

describe('enrichWorkers', () => {
  it('works through a run of slow portals one auction at a time', () => {
    expect(enrichWorkers(todo('slow', 'slow'), byPlatform, 8)).toBe(1)
  })

  it('stays parallel as soon as another portal takes part', () => {
    expect(enrichWorkers(todo('slow', 'fast'), byPlatform, 8)).toBe(8)
  })
})
