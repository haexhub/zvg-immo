import { useMutationObserver } from '@vueuse/core'

/** The theme tokens a chart draws with. A canvas takes colour values, not classes. */
export const CHART_TOKENS = {
  series: ['chart-1', 'chart-2', 'chart-3', 'chart-4'],
  done: 'success',
  pending: 'info',
  open: 'warning',
  error: 'destructive',
  grid: 'border',
  text: 'muted-foreground',
  surface: 'popover',
  ink: 'popover-foreground',
} as const

export function chartColorsFrom(read: (property: string) => string) {
  const value = (token: string) => read(`--${token}`).trim()
  return {
    series: CHART_TOKENS.series.map(value) as [string, string, string, string],
    done: value(CHART_TOKENS.done),
    pending: value(CHART_TOKENS.pending),
    open: value(CHART_TOKENS.open),
    error: value(CHART_TOKENS.error),
    grid: value(CHART_TOKENS.grid),
    text: value(CHART_TOKENS.text),
    surface: value(CHART_TOKENS.surface),
    ink: value(CHART_TOKENS.ink),
  }
}

/** Client only. Reads again when the theme switches the class on `<html>`. */
export function useChartColors() {
  const themeChanges = ref(0)
  useMutationObserver(document.documentElement, () => { themeChanges.value++ }, { attributeFilter: ['class'] })
  return computed(() => {
    void themeChanges.value
    const style = getComputedStyle(document.documentElement)
    return chartColorsFrom(property => style.getPropertyValue(property))
  })
}
