// Bounded run-level recovery for transient LLM provider errors: how long a
// reprocess run waits for its provider before it gives up.

import { type LlmConfig } from '~/server/utils/extract/llm'
import { waitForProviderRecovery } from '~/server/utils/extract/provider-recovery'

/** Transient provider errors (5xx, 408, no response) a run waits out before it
 *  gives up; see transientProviderErrors in runReprocess. */
export const MAX_TRANSIENT_PROVIDER_ERRORS = 3

export function createTransientRecovery() {
  let episodes = 0
  const active = new Map<string, Promise<boolean>>()
  async function wait(config: LlmConfig | null): Promise<boolean> {
    const key = config?.provider === 'claude-proxy' && config.baseUrl ? config.baseUrl : null
    const existing = key ? active.get(key) : undefined
    if (existing) return existing
    if (episodes >= MAX_TRANSIENT_PROVIDER_ERRORS) return false

    episodes++
    const probe = waitForProviderRecovery(config)
    if (key) active.set(key, probe)
    return probe.finally(() => { if (key && active.get(key) === probe) active.delete(key) })
  }
  return { wait, episodes: () => episodes }
}
