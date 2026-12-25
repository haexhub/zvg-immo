import type { StageSelection } from '~/lib/settings-status'
import { usePollWhileActive } from './usePollWhileActive'
import { useSettingsError } from './useSettingsError'
import type { StatusListItem } from './useSettingsStatusOverview'
import { useSettingsTaskOverview } from './useSettingsTaskOverview'

/**
 * Starts work for one country. Every run is detached on the server, so
 * `refresh` is called right after the start and again while work is expected
 * to show up.
 */
export function useCountryStatusActions(country: string, refresh: () => Promise<void>, osmImportRequested: () => boolean) {
  const { t } = useI18n()
  const { normalizeSettingsError } = useSettingsError()
  const { startProgressPolling, anyTrackedTaskRunning } = useSettingsTaskOverview()

  const actionPending = ref<string | null>(null)
  const actionError = ref<string | null>(null)
  const actionStarted = ref<string | null>(null)

  // Translation retries run detached and expose no running/idle status, unlike
  // enrich/reprocess, so maxAttempts alone bounds the window.
  const { start: startTranslationPolling } = usePollWhileActive(() => true, refresh, { intervalMs: 3000, maxAttempts: 10 })

  // The OSM import does not run in this app: the request is only recorded and
  // the host-level daily job clears it, so `requestedAt` stays set for hours.
  // Polling is bounded to a short window right after a manual request.
  const { start: startOsmPolling } = usePollWhileActive(osmImportRequested, refresh, { intervalMs: 30_000, maxAttempts: 20 })

  // The counters only change for good once the run is over.
  watch(() => anyTrackedTaskRunning(), (running, wasRunning) => {
    if (wasRunning && !running) void refresh()
  })

  async function run(key: string, start: () => Promise<unknown>, startedMessage: string): Promise<void> {
    if (actionPending.value) return
    actionPending.value = key
    actionError.value = null
    actionStarted.value = null
    try {
      await start()
      actionStarted.value = startedMessage
      await refresh()
    } catch (err) {
      actionError.value = normalizeSettingsError(err, t('settings.countryOverview.forceError'))
    } finally {
      actionPending.value = null
    }
  }

  const post = (url: string, body?: Record<string, unknown>) => $fetch(url, { method: 'POST', body })

  function retryBucket({ stage, lang }: StageSelection, bucket: 'open' | 'error'): Promise<void> {
    const base = `/api/settings/countries/${country}`
    const open = bucket === 'open'
    const osmImport = stage === 'osm' && !open
    return run('bulk', async () => {
      if (stage === 'translation') {
        await post(`${base}/${open ? 'translation-retry-open' : 'translation-retry-failed'}`, { lang })
        startTranslationPolling()
      } else if (osmImport) {
        await post(`/api/settings/osm-import/${country}`)
      } else {
        startProgressPolling()
        if (stage === 'crawl') await post(`${base}/${open ? 'enrich-backlog' : 'enrich-retry-failed'}`)
        else if (stage === 'llm') await post(`${base}/${open ? 'reprocess-backlog' : 'reprocess-retry-failed'}`)
        else await post(`/api/settings/osm-enrichment/${country}`)
      }
    }, t(osmImport ? 'settings.country.osmImportRequested' : 'settings.country.started'))
      // Only after the refresh is the request visible as `requestedAt`.
      .then(() => { if (osmImport) startOsmPolling() })
  }

  function forceStage(stage: 'crawl' | 'llm'): Promise<void> {
    return run('force', async () => {
      startProgressPolling()
      // Crawling and extraction are separate actions here. The country endpoint
      // defaults to the combined behavior, so opt out of its reprocess follow-up.
      if (stage === 'crawl') await post(`/api/settings/countries/${country}/enrich`, { runExtraction: false })
      else await post(`/api/settings/countries/${country}/reprocess-force`)
    }, t('settings.country.started'))
  }

  function retryItem({ stage }: StageSelection, item: StatusListItem): Promise<void> {
    const base = `/api/settings/auction/${item.platform}/${item.externalId}`
    return run(itemKey(item), async () => {
      if (stage === 'translation') {
        await post(`${base}/translation-retry`, { lang: item.lang })
        startTranslationPolling()
        return
      }
      startProgressPolling()
      if (stage === 'crawl') await post(`${base}/enrich-retry`)
      else if (stage === 'llm') await post(`${base}/reprocess-retry`)
      else await post(`/api/settings/osm-enrichment/${country}`, { platform: item.platform, externalId: item.externalId })
    }, t('settings.country.started'))
  }

  function itemKey(item: StatusListItem): string {
    return `item:${item.platform}:${item.externalId}:${item.lang ?? ''}`
  }

  return { actionPending, actionError, actionStarted, retryBucket, forceStage, retryItem, itemKey }
}
