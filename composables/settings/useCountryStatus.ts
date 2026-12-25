import type { ContentTargetLang } from '~/lib/content-language'
import { countryStages, EMPTY_COUNTS, osmCounts, sumCounts, type StageSelection, type StatusStage } from '~/lib/settings-status'
import type { CountryStatusOverviewData } from './fetchCountryStatusOverview'
import { fetchCountryStatusOverview } from './fetchCountryStatusOverview'
import type { StatusCounts } from './useSettingsStatusOverview'
import { useSettingsError } from './useSettingsError'
import { useSettingsTaskOverview } from './useSettingsTaskOverview'

// Only the latest request may write: a slower earlier one holds older counts.
let requestId = 0

// Shared by the overview, the country table and the country page. Loaded when
// a page opens, on request and after runs, never on a timer: the LLM status
// streams every current auction on the server. The previous counts stay
// visible while new ones load.
export function useCountryStatus() {
  const { t } = useI18n()
  const { normalizeSettingsError } = useSettingsError()
  const { onRunsFinished } = useSettingsTaskOverview()

  const status = useState<CountryStatusOverviewData | null>('settings-country-status', () => null)
  const pending = useState('settings-country-status-pending', () => false)
  const error = useState<string | null>('settings-country-status-error', () => null)

  async function load(): Promise<void> {
    const id = ++requestId
    pending.value = true
    try {
      const result = await fetchCountryStatusOverview()
      if (id !== requestId) return
      status.value = result
      error.value = null
    } catch (err) {
      if (id === requestId) error.value = normalizeSettingsError(err, t('settings.statusOverview.loadError'))
    } finally {
      if (id === requestId) pending.value = false
    }
  }

  onMounted(() => {
    // An error from another page or an expired session no longer applies.
    error.value = null
    void load()
  })
  onRunsFinished(() => { void load() })

  function osmStatus(country: string) {
    return status.value?.osm.find((item) => item.code === country)
  }

  function translationCounts(country: string, lang: ContentTargetLang): StatusCounts {
    return status.value?.translation[country]?.[lang] ?? EMPTY_COUNTS
  }

  /** Without a language, translation is the sum over the country's languages. */
  function stageCounts(country: string, { stage, lang }: StageSelection): StatusCounts {
    if (stage === 'osm') return osmCounts(osmStatus(country))
    if (stage !== 'translation') return status.value?.[stage][country] ?? EMPTY_COUNTS
    if (lang) return translationCounts(country, lang)
    return sumCounts(countryStages(country).filter((item) => item.stage === 'translation').map((item) => translationCounts(country, item.lang!)))
  }

  function totalCounts(stage: StatusStage, countries: string[]): StatusCounts {
    return sumCounts(countries.map((country) => stageCounts(country, { stage })))
  }

  return { status, pending, error, load, osmStatus, stageCounts, totalCounts }
}
