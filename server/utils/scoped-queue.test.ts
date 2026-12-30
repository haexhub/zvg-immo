import { afterEach, describe, expect, it } from 'vitest'
import { holdTasksUntilMigrated } from './exclusive-task'
import { createScopedQueue } from './scoped-queue'

afterEach(() => holdTasksUntilMigrated(Promise.resolve()))

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(limit: number) {
  const queue = createScopedQueue('test', async () => limit)
  const started: string[] = []
  const release = new Map<string, () => void>()
  const run = (name: string, scope: string[] | null) => queue.run(scope, async () => {
    started.push(name)
    await new Promise<void>((resolve) => release.set(name, resolve))
    return name
  })
  const finish = async (name: string) => { release.get(name)!(); await tick() }
  return { queue, started, run, finish }
}

describe('createScopedQueue', () => {
  it('runs disjoint scopes together, up to the limit', async () => {
    const { started, run, finish } = setup(2)
    void run('it', ['it'])
    void run('gr', ['gr'])
    void run('cz', ['cz'])
    await tick()
    expect(started).toEqual(['it', 'gr'])
    await finish('it')
    expect(started).toEqual(['it', 'gr', 'cz'])
  })

  it('runs overlapping scopes one after the other', async () => {
    const { started, run, finish } = setup(3)
    void run('first', ['it', 'gr'])
    void run('second', ['gr'])
    await tick()
    expect(started).toEqual(['first'])
    await finish('first')
    expect(started).toEqual(['first', 'second'])
  })

  it('does not let a later run overtake a waiting run for every scope', async () => {
    const { started, run, finish } = setup(3)
    void run('it', ['it'])
    void run('all', null)
    void run('gr', ['gr'])
    await tick()
    expect(started).toEqual(['it'])
    await finish('it')
    expect(started).toEqual(['it', 'all'])
    await finish('all')
    expect(started).toEqual(['it', 'all', 'gr'])
  })

  it('frees the place of a failed run and reports whether runs are open', async () => {
    const { queue, started, run, finish } = setup(1)
    const failing = queue.run(['it'], async () => { throw new Error('boom') })
    expect(queue.isActive()).toBe(true)
    const next = run('gr', ['gr'])
    await expect(failing).rejects.toThrow('boom')
    await tick()
    expect(started).toEqual(['gr'])
    await finish('gr')
    await expect(next).resolves.toBe('gr')
    expect(queue.isActive()).toBe(false)
  })

  it('starts only after the migrations finished', async () => {
    let finishMigrations!: () => void
    holdTasksUntilMigrated(new Promise<void>((resolve) => { finishMigrations = resolve }))
    const { started, run } = setup(2)
    void run('it', ['it'])
    await tick()
    expect(started).toEqual([])
    finishMigrations()
    await tick()
    expect(started).toEqual(['it'])
  })

  it('lets a superseding run abort only the runs that share a country', async () => {
    const queue = createScopedQueue('test', async () => 3)
    const signals = new Map<string, AbortSignal>()
    const release = new Map<string, () => void>()
    const run = (name: string, scope: string[] | null, supersede = false) => queue.run(scope, async (signal) => {
      signals.set(name, signal)
      await new Promise<void>((resolve) => release.set(name, resolve))
    }, { supersede })
    const itRun = run('it', ['it'])
    const grRun = run('gr', ['gr'])
    const waiting = run('waiting', ['it'])
    const waitingResult = expect(waiting).rejects.toThrow('neueren Lauf')
    const itResult = expect(itRun).rejects.toThrow('neueren Lauf')
    await tick()
    const newer = run('newer', ['it'], true)
    // A waiting run leaves at once; the active one first cleans up.
    await waitingResult
    expect(signals.get('it')!.aborted).toBe(true)
    expect(signals.get('gr')!.aborted).toBe(false)
    expect(signals.has('newer')).toBe(false)
    release.get('it')!()
    await itResult
    await tick()
    expect(signals.has('waiting')).toBe(false)
    release.get('newer')!()
    release.get('gr')!()
    await Promise.all([newer, grRun])
  })
})
