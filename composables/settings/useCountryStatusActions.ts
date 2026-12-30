import type { StageSelection } from '~/lib/settings-status'
import { usePollWhileActive } from './usePollWhileActive'
import { useSettingsError } from './useSettingsError'
import type { StatusListItem } from './useSettingsStatusOverview'
import { useSettingsTaskOverview } from './useSettingsTaskOverview'

const RUN_OF_STAGE = { crawl: 'enrich', llm: 'reprocess', osm: 'externalEnrichment' } as const

/**
 * Starts work for one country; a getter lets one list serve several. Every run is detached on the server, so
 * `refresh` is called right after the start and again while work is expected
 * to show up.
 */
export function useCountryStatusActions(country: MaybeRefOrGetter<string>, refresh: () => Promise<void>, osmImportRequested: () => boolean, osmDataMissing: () => boolean = () => false) {
  const { t } = useI18n()
  const { normalizeSettingsError } = useSettingsError()
  const { startProgressPolling } = useSettingsTaskOverview()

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

  async function run(key: string, start: () => Promise<{ started?: boolean }>, startedMessage: string): Promise<void> {
    if (actionPending.value) return
    actionPending.value = key
    actionError.value = null
    actionStarted.value = null
    try {
      // The shown counts can be older than the server's: then nothing starts.
      const { started } = await start()
      actionStarted.value = started === false ? t('settings.country.nothingToDo') : startedMessage
      await refresh()
    } catch (err) {
      actionError.value = normalizeSettingsError(err, t('settings.countryOverview.forceError'))
    } finally {
      actionPending.value = null
    }
  }

  const post = (url: string, body?: Record<string, unknown>) => $fetch<{ started?: boolean }>(url, { method: 'POST', body })

  function retryBucket({ stage, lang }: StageSelection, bucket: 'open' | 'error'): Promise<void> {
    const base = `/api/settings/countries/${toValue(country)}`
    const open = bucket === 'open'
    // Attaching needs the country's OSM data; without it the only useful step is importing it.
    const osmImport = stage === 'osm' && osmDataMissing()
    return run('bulk', async () => {
      if (stage === 'translation') {
        const result = await post(`${base}/${open ? 'translation-retry-open' : 'translation-retry-failed'}`, { lang })
        startTranslationPolling()
        return result
      }
      if (osmImport) return post(`/api/settings/osm-import/${toValue(country)}`)
      startProgressPolling(RUN_OF_STAGE[stage])
      if (stage === 'crawl') return post(`${base}/${open ? 'enrich-backlog' : 'enrich-retry-failed'}`)
      if (stage === 'llm') return post(`${base}/${open ? 'reprocess-backlog' : 'reprocess-retry-failed'}`)
      return post(`/api/settings/osm-enrichment/${toValue(country)}`)
    }, t(osmImport ? 'settings.country.osmImportRequested' : 'settings.country.started'))
      // Only after the refresh is the request visible as `requestedAt`.
      .then(() => { if (osmImport) startOsmPolling() })
  }

  function forceStage(stage: 'crawl' | 'llm'): Promise<void> {
    return run('force', async () => {
      startProgressPolling(RUN_OF_STAGE[stage])
      // Crawling and extraction are separate actions here. The country endpoint
      // defaults to the combined behavior, so opt out of its reprocess follow-up.
      if (stage === 'crawl') return post(`/api/settings/countries/${toValue(country)}/enrich`, { runExtraction: false })
      return post(`/api/settings/countries/${toValue(country)}/reprocess-force`)
    }, t('settings.country.started'))
  }

  function retryItem({ stage }: StageSelection, item: StatusListItem): Promise<void> {
    const base = `/api/settings/auction/${item.platform}/${item.externalId}`
    return run(itemKey(item), async () => {
      if (stage === 'translation') {
        const result = await post(`${base}/translation-retry`, { lang: item.lang })
        startTranslationPolling()
        return result
      }
      startProgressPolling(RUN_OF_STAGE[stage])
      if (stage === 'crawl') return post(`${base}/enrich-retry`)
      if (stage === 'llm') return post(`${base}/reprocess-retry`)
      return post(`/api/settings/osm-enrichment/${toValue(country)}`, { platform: item.platform, externalId: item.externalId })
    }, t('settings.country.started'))
  }

  function itemKey(item: StatusListItem): string {
    return `item:${item.platform}:${item.externalId}:${item.lang ?? ''}`
  }

  return { actionPending, actionError, actionStarted, retryBucket, forceStage, retryItem, itemKey }
}
