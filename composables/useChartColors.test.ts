import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CHART_TOKENS, chartColorsFrom } from './useChartColors'

const theme = readFileSync(new URL('../assets/css/tailwind.css', import.meta.url), 'utf8')
const block = (selector: string) => theme.slice(theme.indexOf(`\n${selector} {`)).split('\n}')[0]!

describe('chart colours', () => {
  it('reads every colour from its token', () => {
    const colors = chartColorsFrom(name => ` value of ${name} `)
    expect(colors.series[0]).toBe('value of --chart-1')
    expect(colors.grid).toBe('value of --border')
    expect(colors.ink).toBe('value of --popover-foreground')
  })

  it.each([':root', '.dark'])('defines every token it reads in %s', (selector) => {
    for (const token of Object.values(CHART_TOKENS).flat()) expect(block(selector)).toContain(`\n  --${token}:`)
  })
})
