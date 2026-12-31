import type { AuctionActivity } from '~/server/utils/auction-activity'
import { usePollWhileActive } from './usePollWhileActive'
import { useSettingsError } from './useSettingsError'

/** What the runs do with one country's auctions right now. Polled as long as
 *  the list is open, because scheduled runs start without any action here; the
 *  endpoint only reads memory. */
export function useAuctionActivity(country: string, stage: 'crawl' | 'llm', keys: () => string[]) {
  const { normalizeSettingsError } = useSettingsError()
  const activity = ref<AuctionActivity>({ active: [], states: {} })
  const now = ref(Date.now())

  async function load(): Promise<void> {
    try {
      activity.value = await $fetch<AuctionActivity>('/api/settings/auction-activity', {
        query: { country, stage, key: keys() },
      })
      now.value = Date.now()
    } catch (err) {
      // Ends an expired session; otherwise the next tick simply tries again.
      normalizeSettingsError(err, '')
    }
  }

  const { start } = usePollWhileActive(() => true, load, { intervalMs: 3000 })
  onMounted(() => {
    void load()
    start()
  })

  return { activity, now, load }
}
