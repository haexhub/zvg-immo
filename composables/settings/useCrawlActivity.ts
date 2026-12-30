import type { CrawlActivity } from '~/server/utils/crawl-activity'
import { usePollWhileActive } from './usePollWhileActive'
import { useSettingsError } from './useSettingsError'

/** Countries being crawled right now. Polled as long as the page is open,
 *  because scheduled runs start without any action here. */
export function useCrawlActivity(onCountryFinished: () => void) {
  const { normalizeSettingsError } = useSettingsError()
  const activity = ref<Record<string, CrawlActivity>>({})

  async function load(): Promise<void> {
    try {
      const next = await $fetch<Record<string, CrawlActivity>>('/api/settings/crawl-activity')
      const finished = Object.keys(activity.value).some((country) => !next[country])
      activity.value = next
      if (finished) onCountryFinished()
    } catch (err) {
      // Ends an expired session; otherwise the next tick simply tries again.
      normalizeSettingsError(err, '')
    }
  }

  const { start } = usePollWhileActive(() => true, load, { intervalMs: 5000 })
  onMounted(() => {
    void load()
    start()
  })

  return { activity, load }
}
