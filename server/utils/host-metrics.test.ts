import { describe, expect, it } from 'vitest'
import { parseLoad15, parseMeminfo, readHostMetrics } from './host-metrics'

describe('host metrics', () => {
  it('reads memory and swap from meminfo', () => {
    const text = 'MemTotal: 1000 kB\nMemFree: 10 kB\nMemAvailable: 400 kB\nSwapTotal: 200 kB\nSwapFree: 50 kB\n'
    expect(parseMeminfo(text)).toEqual({
      memory: { total: 1_024_000, used: 614_400 },
      swap: { total: 204_800, used: 153_600 },
    })
    expect(parseMeminfo('')).toEqual({ memory: null, swap: null })
  })

  it('reads the 15 minute load', () => {
    expect(parseLoad15('5.42 5.03 4.68 1/1673 52\n')).toBe(4.68)
    expect(parseLoad15('')).toBeNull()
  })

  it('reports the disk of this machine', async () => {
    const { disk } = await readHostMetrics()
    expect(disk!.used).toBeGreaterThan(0)
    expect(disk!.total).toBeGreaterThan(disk!.used)
  })
})
