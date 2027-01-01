import { beforeEach, describe, expect, it, vi } from 'vitest'

const stored = vi.hoisted(() => ({ value: null as number | null }))
vi.mock('~/server/utils/db', () => ({ getPool: () => ({}) }))
vi.mock('~/server/utils/app-settings', () => ({ getReprocessLanes: async () => stored.value }))

import { resolveReprocessLanes } from './reprocess-lanes'

describe('resolveReprocessLanes', () => {
  beforeEach(() => { stored.value = null })

  it('defaults to two runs at once', async () => {
    await expect(resolveReprocessLanes()).resolves.toBe(2)
  })

  it('takes the admin-set value', async () => {
    stored.value = 30
    await expect(resolveReprocessLanes()).resolves.toBe(30)
  })
})
