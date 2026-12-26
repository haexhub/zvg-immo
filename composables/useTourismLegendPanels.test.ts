import { computed, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Nuxt auto-imports replaced with plain Vue reactivity.
beforeEach(() => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
})

describe('useTourismLegendPanels', () => {
  it('starts with every panel closed by default', async () => {
    const { useTourismLegendPanels } = await import('./useTourismLegendPanels')
    const panels = useTourismLegendPanels()
    expect(panels.tourismGridPanelOpen.value).toBe(false)
    expect(panels.tourismVisitorPanelOpen.value).toBe(false)
  })

  it('keeps at most one panel open', async () => {
    const { useTourismLegendPanels } = await import('./useTourismLegendPanels')
    const panels = useTourismLegendPanels()
    panels.tourismGridPanelOpen.value = true
    expect(panels.tourismGridPanelOpen.value).toBe(true)

    panels.tourismVisitorPanelOpen.value = true
    expect(panels.tourismGridPanelOpen.value).toBe(false)
    expect(panels.tourismVisitorPanelOpen.value).toBe(true)
  })

  it('closing a panel that is not open leaves the open one alone', async () => {
    const { useTourismLegendPanels } = await import('./useTourismLegendPanels')
    const panels = useTourismLegendPanels()
    panels.tourismVisitorPanelOpen.value = true
    panels.tourismGridPanelOpen.value = false
    expect(panels.tourismVisitorPanelOpen.value).toBe(true)
    panels.tourismVisitorPanelOpen.value = false
    expect(panels.tourismVisitorPanelOpen.value).toBe(false)
  })
})
