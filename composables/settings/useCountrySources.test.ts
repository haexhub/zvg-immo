import { computed, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCountrySources } from './useCountrySources'

vi.mock('./useSettingsError', () => ({
  useSettingsError: () => ({ normalizeSettingsError: (_err: unknown, fallback: string) => fallback }),
}))

const sources = [{ code: 'fr', name: 'Frankreich', enabled: false, platforms: [] }]

function setup(fetchMock: () => Promise<unknown>) {
  vi.stubGlobal('$fetch', fetchMock)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  vi.stubGlobal('useCountryLabel', () => (code: string) => code)
  vi.stubGlobal('useState', () => ref(sources))
  return useCountrySources()
}

afterEach(() => vi.unstubAllGlobals())

describe('setEnabled', () => {
  it('reports a saved change', async () => {
    const { setEnabled } = setup(() => Promise.resolve({ countries: [{ ...sources[0], enabled: true }] }))
    expect(await setEnabled('fr', true)).toBe(true)
  })

  it('reports a failed save', async () => {
    const { setEnabled, error } = setup(() => Promise.reject(new Error('down')))
    expect(await setEnabled('fr', true)).toBe(false)
    expect(error.value).toBe('settings.sources.saveError')
  })
})
