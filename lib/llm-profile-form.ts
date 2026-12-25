import type { LlmExecutionMode, LlmProvider } from '~/server/utils/app-settings'

/** A profile as GET /api/settings/llm-profiles returns it: the key itself never leaves the server. */
export interface LlmProfile {
  id: string
  name: string
  provider: LlmProvider
  baseUrl: string
  model: string
  executionMode: LlmExecutionMode
  apiKeySet: boolean
  apiKeyMissing: boolean
}

export interface LlmProfileForm {
  id: string
  name: string
  provider: LlmProvider
  baseUrl: string
  model: string
  executionMode: LlmExecutionMode
  apiKey: string
  clearApiKey: boolean
}

export const LLM_PROVIDER_PRESETS: Record<LlmProvider, { baseUrl: string; model: string }> = {
  'claude-proxy': { baseUrl: 'http://haex-claude-proxy:8080', model: 'claude-sonnet-5' },
  'gemini-native': { baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-flash-latest' },
  'openai-compatible': { baseUrl: 'https://api.openai.com/v1', model: '' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: '' },
  'abacus-proxy': { baseUrl: 'http://haex-abacus-proxy:8080/v1', model: 'ROUTE_LLM_LOW' },
}

function localProfileId(): string {
  // randomUUID needs a secure context, which a plain-http admin host is not.
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `profile_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`
}

export function newLlmProfileForm(name = ''): LlmProfileForm {
  return { id: localProfileId(), name, provider: 'gemini-native', ...LLM_PROVIDER_PRESETS['gemini-native'], executionMode: 'sync', apiKey: '', clearApiKey: false }
}

export function llmProfileToForm({ id, name, provider, baseUrl, model, executionMode }: LlmProfile): LlmProfileForm {
  return { id, name, provider, baseUrl, model, executionMode, apiKey: '', clearApiKey: false }
}

function isOpenAiBatchBaseUrl(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl)
    return url.protocol === 'https:' && url.hostname === 'api.openai.com' && url.pathname.replace(/\/+$/, '') === '/v1'
  } catch {
    return false
  }
}

export function supportsBatch({ provider, baseUrl }: Pick<LlmProfileForm, 'provider' | 'baseUrl'>): boolean {
  if (provider === 'openai-compatible') return isOpenAiBatchBaseUrl(baseUrl)
  return provider !== 'abacus-proxy'
}

/** A stored key belongs to the endpoint it was entered for. The server drops it
 *  when provider or host change, so it is never sent to somebody else. */
export function keepsStoredKey(stored: Pick<LlmProfileForm, 'provider' | 'baseUrl'>, next: Pick<LlmProfileForm, 'provider' | 'baseUrl'>): boolean {
  if (stored.provider !== next.provider) return false
  try {
    return new URL(stored.baseUrl).origin === new URL(next.baseUrl).origin
  } catch {
    return stored.baseUrl === next.baseUrl
  }
}

/** Mirrors the server: every provider but Gemini needs a key for batch jobs. */
export function canSelectBatch(form: LlmProfileForm, apiKeySet: boolean, batchBroken: boolean): boolean {
  if (batchBroken || !supportsBatch(form)) return false
  return form.provider === 'gemini-native' || (apiKeySet && !form.clearApiKey) || !!form.apiKey
}

/** The route takes the whole list. Every other profile goes back as it is
 *  stored, without a key: a missing key means "keep" on the server. */
export function buildLlmProfilesBody(stored: LlmProfile[], form: LlmProfileForm, batchAllowed: boolean) {
  const edited = {
    id: form.id,
    name: form.name.trim() || form.provider,
    provider: form.provider,
    baseUrl: form.baseUrl.trim(),
    model: form.model.trim(),
    executionMode: form.executionMode === 'batch' && batchAllowed ? 'batch' as const : 'sync' as const,
    ...(form.apiKey ? { apiKey: form.apiKey } : form.clearApiKey ? { apiKey: '' } : {}),
  }
  const others = stored.map(({ id, name, provider, baseUrl, model, executionMode }) => ({ id, name, provider, baseUrl, model, executionMode }))
  return {
    profiles: others.some((profile) => profile.id === form.id)
      ? others.map((profile) => (profile.id === form.id ? edited : profile))
      : [...others, edited],
  }
}

export type LlmProfileState = 'keyMissing' | 'signedIn' | 'signedOut' | 'signInUnknown' | 'keySet' | 'noKey'

/** `signedIn` is null as long as the sign-in of the subscription is not known. */
export function llmProfileState(profile: LlmProfile, signedIn: Partial<Record<LlmProvider, boolean | null>>): LlmProfileState {
  if (profile.apiKeyMissing) return 'keyMissing'
  if (profile.provider === 'claude-proxy' || profile.provider === 'abacus-proxy') {
    const state = signedIn[profile.provider] ?? null
    return state === null ? 'signInUnknown' : state ? 'signedIn' : 'signedOut'
  }
  return profile.apiKeySet ? 'keySet' : 'noKey'
}
