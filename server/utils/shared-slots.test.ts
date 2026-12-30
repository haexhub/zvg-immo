import { describe, expect, it } from 'vitest'
import { createSharedSlots } from './shared-slots'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('createSharedSlots', () => {
  it('shares the limit between callers and takes them in order', async () => {
    const withSlot = createSharedSlots()
    const started: string[] = []
    const release = new Map<string, () => void>()
    const run = (name: string) => withSlot(2, async () => {
      started.push(name)
      await new Promise<void>((resolve) => release.set(name, resolve))
    })
    const all = [run('a1'), run('a2'), run('a3'), run('b1')]
    await tick()
    expect(started).toEqual(['a1', 'a2'])
    release.get('a1')!()
    await tick()
    expect(started).toEqual(['a1', 'a2', 'a3'])
    release.get('a2')!()
    await tick()
    expect(started).toEqual(['a1', 'a2', 'a3', 'b1'])
    release.get('a3')!()
    release.get('b1')!()
    await Promise.all(all)
  })

  it('frees the slot of a failed call', async () => {
    const withSlot = createSharedSlots()
    await expect(withSlot(1, async () => { throw new Error('boom') })).rejects.toThrow('boom')
    await expect(withSlot(1, async () => 'ok')).resolves.toBe('ok')
  })
})
