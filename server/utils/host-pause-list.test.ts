import { describe, expect, it } from 'vitest'
import { listHostPauses } from './host-pause-list'

const pause = (ms: number) => ({ until: Date.now() + ms, strikes: 0, forbiddenStrikes: 0 })

describe('listHostPauses', () => {
  it('names each host once with its later end and drops short pauses', async () => {
    const boeUntil = Date.now() + 3_600_000
    const list = await listHostPauses(
      { 'boe.es': pause(120_000), 'kip.net': pause(10_000) },
      async () => ({ captchaCooldownUntil: boeUntil }),
    )
    expect(list).toEqual([{ host: 'boe.es', until: boeUntil }])
  })

  it('keeps the other pauses when the BOE state cannot be read', async () => {
    const list = await listHostPauses({ 'kip.net': pause(120_000) }, async () => { throw new Error('broken') })
    expect(list.map(({ host }) => host)).toEqual(['kip.net'])
  })
})
