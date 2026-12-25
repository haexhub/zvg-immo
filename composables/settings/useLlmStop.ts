import { useSettingsAction } from './useSettingsAction'

/** The AI kill switch. Shared, so the problem list and the switch agree. */
export function useLlmStop() {
  const { pending: loading, error, run } = useSettingsAction()
  const { pending: saving, error: saveError, run: runSave } = useSettingsAction()
  const pending = computed(() => loading.value || saving.value)
  const stopped = useState<boolean | null>('settings-llm-stopped', () => null)

  async function load(): Promise<void> {
    const result = await run(() => $fetch<{ enabled: boolean }>('/api/settings/llm-kill-switch'), 'settings.llmKillSwitch.loadError')
    if (result) stopped.value = result.enabled
  }

  // Applies immediately, without a confirmation: the whole point is stopping
  // every LLM call as fast as possible in an incident.
  async function setStopped(enabled: boolean): Promise<void> {
    const result = await runSave(
      () => $fetch<{ enabled: boolean }>('/api/settings/llm-kill-switch', { method: 'PUT', body: { enabled } }),
      'settings.llmKillSwitch.saveError',
    )
    if (result) stopped.value = result.enabled
  }

  return { stopped, pending, error, saveError, load, setStopped }
}
