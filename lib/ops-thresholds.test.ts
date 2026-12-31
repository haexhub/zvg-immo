import { describe, expect, it } from 'vitest'
import { daysUntilFull, opsLevel } from './ops-thresholds'

const day = 24 * 60 * 60 * 1000
const series = (days: number, perDay: number) =>
  Array.from({ length: days }, (_, index) => ({ at: index * day, used: 100 + index * perDay }))

describe('opsLevel', () => {
  it('turns at the thresholds', () => {
    expect(opsLevel('disk', 0.79)).toBe('ok')
    expect(opsLevel('disk', 0.8)).toBe('warning')
    expect(opsLevel('disk', 0.9)).toBe('critical')
    expect(opsLevel('load', 2)).toBe('warning')
  })
})

describe('daysUntilFull', () => {
  it('extrapolates the growth', () => {
    expect(daysUntilFull(series(8, 10), 270)).toBe(10)
  })

  it('looks at the last two weeks only', () => {
    const flatThenGrowing = [...series(30, 0), ...series(15, 10).map((s) => ({ ...s, at: s.at + 30 * day }))]
    expect(daysUntilFull(flatThenGrowing, 340)).toBe(10)
  })

  it('says nothing with under a week of history or without growth', () => {
    expect(daysUntilFull(series(7, 10), 1000)).toBeNull()
    expect(daysUntilFull(series(10, 0), 1000)).toBeNull()
    expect(daysUntilFull(series(10, -5), 1000)).toBeNull()
    expect(daysUntilFull([], 1000)).toBeNull()
  })
})
