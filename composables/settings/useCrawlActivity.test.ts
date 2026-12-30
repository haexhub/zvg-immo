import { ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCrawlActivity } from './useCrawlActivity'

vi.mock('./useSettingsError', () => ({
  useSettingsError: () => ({ normalizeSettingsError: (_err: unknown, fallback: string) => fallback }),
}))

afterEach(() => vi.unstubAllGlobals())

describe('useCrawlActivity', () => {
  it('reloads the counts once, when the last crawl ended', async () => {
    const responses = [{ fr: 'running', gr: 'running' }, { gr: 'running' }, {}, {}]
    vi.stubGlobal('$fetch', vi.fn(async () => responses.shift()))
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('onMounted', () => {})
    vi.stubGlobal('onBeforeUnmount', () => {})
    const reload = vi.fn()
    const { load } = useCrawlActivity(reload)

    await load()
    await load()
    expect(reload).not.toHaveBeenCalled()
    await load()
    await load()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
