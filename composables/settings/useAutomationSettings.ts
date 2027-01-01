import { useSettingsAction } from './useSettingsAction'

export interface AutomationSettings {
  crawlersEnabled: boolean
  llmEnabled: boolean
  /** Admin-set LLM calls per scheduled run; null = the env default applies. */
  llmMaxPerRun: number | null
  llmMaxPerRunDefault: number
  /** Candidates reprocessed in parallel; null = the env default applies. */
  llmConcurrency: number | null
  llmConcurrencyDefault: number
  /** Enrich runs at once, each for other countries; null = the env default. */
  enrichLanes: number | null
  enrichLanesDefault: number
  /** Reprocess (AI extraction) runs at once; null = the default. */
  reprocessLanes: number | null
  reprocessLanesDefault: number
}

export function useAutomationSettings() {
  const { pending, error, run } = useSettingsAction()
  const settings = ref<AutomationSettings | null>(null)

  const read = () => $fetch<AutomationSettings>('/api/settings/automation', { cache: 'no-store' })

  async function load(): Promise<void> {
    const result = await run(read, 'settings.automation.loadError')
    if (result) settings.value = result
  }

  /** The switches and the limits live on different pages but share one record.
   *  Reading it again right before writing keeps an open page from resetting
   *  what the other one changed. */
  async function save(patch: Partial<AutomationSettings>): Promise<boolean> {
    const result = await run(
      async () => $fetch<AutomationSettings>('/api/settings/automation', { method: 'PUT', body: { ...await read(), ...patch } }),
      'settings.automation.saveError',
    )
    if (result) settings.value = result
    return !!result
  }

  return { settings, pending, error, load, save }
}
