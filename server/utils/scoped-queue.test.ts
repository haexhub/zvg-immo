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
})
