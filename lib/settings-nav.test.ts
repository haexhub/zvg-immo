import { describe, expect, it } from 'vitest'
import { activeSettingsNavKey } from './settings-nav'

describe('activeSettingsNavKey', () => {
  it('marks the area of the current page', () => {
    expect(activeSettingsNavKey('/settings')).toBe('overview')
    expect(activeSettingsNavKey('/settings/countries/bg')).toBe('countries')
  })

  it('does not confuse areas that share a prefix', () => {
    expect(activeSettingsNavKey('/settings/ai')).toBe('ai')
    expect(activeSettingsNavKey('/settings/ai-costs')).toBe('aiCosts')
  })
})
