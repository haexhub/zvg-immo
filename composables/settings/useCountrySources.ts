import type { CountrySourceSetting, CountrySourceSettings } from '~/server/utils/country-source-settings'
import { useSettingsAction } from './useSettingsAction'

/** All registered countries and whether they are crawled and searchable. */
export function useCountrySources() {
  const { pending, error, run } = useSettingsAction()
  const countryLabel = useCountryLabel()
  const sources = useState<CountrySourceSetting[] | null>('settings-country-sources', () => null)

  const sortedSources = computed(() => [...(sources.value ?? [])]
    .sort((a, b) => countryLabel(a.code, a.name).localeCompare(countryLabel(b.code, b.name))))
  const enabledCodes = computed(() => (sources.value ?? []).filter((source) => source.enabled).map((source) => source.code))

  async function load(): Promise<void> {
    const result = await run(() => $fetch<CountrySourceSettings>('/api/settings/countries'), 'settings.sources.loadError')
    if (result) sources.value = result.countries
  }

  /** Resolves to whether the change was saved. */
  async function setEnabled(code: string, enabled: boolean): Promise<boolean> {
    // The endpoint replaces the whole list, so a second change must wait for
    // the first one; the switches are disabled while `pending` is set.
    if (!sources.value || pending.value) return false
    const previous = sources.value
    sources.value = previous.map((source) => (source.code === code ? { ...source, enabled } : source))
    const enabledCountries = enabledCodes.value
    const result = await run(
      () => $fetch<CountrySourceSettings>('/api/settings/countries', { method: 'PUT', body: { enabledCountries } }),
      'settings.sources.saveError',
    )
    sources.value = result?.countries ?? previous
    return result !== undefined
  }

  return { sources, sortedSources, enabledCodes, pending, error, load, setEnabled }
}
