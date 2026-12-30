import type { CrawlActivity } from '~/server/utils/crawl-activity'
import { usePollWhileActive } from './usePollWhileActive'
import { useSettingsError } from './useSettingsError'

/** Countries being crawled right now. Polled as long as the page is open,
 *  because scheduled runs start without any action here. */
export function useCrawlActivity(onAllFinished: () => void) {
  const { normalizeSettingsError } = useSettingsError()
  const activity = ref<Record<string, CrawlActivity>>({})

  async function load(): Promise<void> {
    try {
      const next = await $fetch<Record<string, CrawlActivity>>('/api/settings/crawl-activity')
      // Not per country: the counts are expensive to load, and a refresh run
      // finishes countries every few seconds.
      const finished = Object.keys(activity.value).length > 0 && Object.keys(next).length === 0
      activity.value = next
      if (finished) onAllFinished()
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
