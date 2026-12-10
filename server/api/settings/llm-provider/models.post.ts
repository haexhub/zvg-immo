// Populates the /settings "Modell"-Select with the actually valid/available
// models for the selected provider, instead of a free-text field the admin
// could typo. Each provider's model space comes from a different source:
// - claude-proxy: haex-claude-proxy's own /v1/models (no auth — see
//   server/utils/claude-proxy.ts, which uses PROXY_SETUP_TOKEN only for the
//   /setup/* config endpoints, not /v1/*).
// - gemini-native: Google's ListModels endpoint, which needs an API key.
//   Model availability genuinely varies by key (see providers/gemini-native.ts
//   DEFAULT_MODEL comment — 'gemini-2.5-flash' 404s for newly created keys),
//   so this is queried live rather than hard-coded.
// - openrouter: OpenRouter's own /models catalog (public, no auth needed).
// - abacus-proxy: haex-abacus-proxy's /v1/models (OpenAI shape, CLI model ids).
// - openai-compatible: the de-facto `GET {baseUrl}/models` listing (OpenAI,
//   Abacus.AI RouteLLM, ...). Not every self-hosted endpoint offers it, so the
//   UI keeps a free-text input and only uses this list as suggestions.

import { apiErrorStatusCode } from '~/lib/api-error'
import { getPool } from '~/server/utils/db'
import { getLlmProviderOverride, getLlmProviderProfiles, type LlmProviderScope } from '~/server/utils/app-settings'

export interface LlmModelOption {
  id: string
  label: string
}

async function fetchClaudeProxyModels(baseUrl: string): Promise<LlmModelOption[]> {
  const res = await $fetch<{ data: { id: string; display_name?: string }[] }>(
    `${baseUrl.replace(/\/$/, '')}/v1/models`,
    { signal: AbortSignal.timeout(10_000) },
  )
  return (res.data ?? []).map((m) => ({ id: m.id, label: m.display_name || m.id }))
}

// Extraction sends `response_format: { type: 'json_schema', strict: true }`
// (see providers/openai-compatible.ts), so only models whose endpoint
// actually supports structured_outputs are offered here.
export async function fetchOpenRouterModels(baseUrl: string): Promise<LlmModelOption[]> {
  const res = await $fetch<{ data: { id: string; name?: string }[] }>(
    `${baseUrl.replace(/\/$/, '')}/models`,
    { query: { supported_parameters: 'structured_outputs' }, signal: AbortSignal.timeout(10_000) },
  )
  return (res.data ?? []).map((m) => ({ id: m.id, label: m.name || m.id }))
}

export async function fetchOpenAiCompatibleModels(baseUrl: string, apiKey: string): Promise<LlmModelOption[]> {
  const res = await $fetch<{ data?: { id: string; display_name?: string; name?: string }[] }>(
    `${baseUrl.replace(/\/$/, '')}/models`,
    {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : undefined,
      signal: AbortSignal.timeout(10_000),
    },
  )
  return (res.data ?? [])
    .filter((m) => typeof m.id === 'string' && m.id)
    .map((m) => ({ id: m.id, label: m.display_name || m.name || m.id }))
}

async function fetchGeminiModels(apiKey: string): Promise<LlmModelOption[]> {
  const options: LlmModelOption[] = []
  let pageToken: string | undefined
  do {
    const res = await $fetch<{
      models: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[]
      nextPageToken?: string
    }>('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': apiKey },
      query: { pageSize: 1000, pageToken },
      signal: AbortSignal.timeout(10_000),
    })
    options.push(
      ...(res.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name })),
    )
    pageToken = res.nextPageToken
  } while (pageToken)
  return options
}

// Logs the upstream failure and keeps it as `cause`, so a rejected key, a TLS
// error and a schema break are told apart in the log. Always 502: passing an
// upstream 401 through would trip the settings UI's session-expiry handling.
function upstreamModelsError(label: string, err: unknown) {
  console.warn(`[settings/llm-models] ${label} model list failed`, err)
  const status = apiErrorStatusCode(err)
  const statusMessage = status === 401 || status === 403
    ? `${label}: API-Key abgelehnt (HTTP ${status}), Modelle konnten nicht geladen werden.`
    : status !== null
      ? `${label} antwortete mit HTTP ${status}, Modelle konnten nicht geladen werden.`
      : `${label} nicht erreichbar, Modelle konnten nicht geladen werden.`
  return createError({ statusCode: 502, statusMessage, cause: err })
}

export default defineEventHandler(async (event) => {
  const body = (await readBody<{
    provider?: string
    baseUrl?: string
    apiKey?: string
    scope?: LlmProviderScope
    profileId?: string
  }>(event)) ?? {}
  const provider = String(body.provider ?? '')
  const baseUrl = String(body.baseUrl ?? '')
  const typedApiKey = typeof body.apiKey === 'string' ? body.apiKey : ''
  const scope = body.scope === 'translation' ? 'translation' : 'extraction'
  const profileId = typeof body.profileId === 'string' ? body.profileId : ''

  if (provider === 'claude-proxy') {
    if (!baseUrl) throw createError({ statusCode: 400, statusMessage: 'baseUrl fehlt.' })
    try {
      return { models: await fetchClaudeProxyModels(baseUrl) }
    } catch (err) {
      throw upstreamModelsError('Proxy', err)
    }
  }

  if (provider === 'openrouter') {
    if (!baseUrl) throw createError({ statusCode: 400, statusMessage: 'baseUrl fehlt.' })
    try {
      return { models: await fetchOpenRouterModels(baseUrl) }
    } catch (err) {
      throw upstreamModelsError('OpenRouter', err)
    }
  }

  if (provider === 'gemini-native' || provider === 'openai-compatible' || provider === 'abacus-proxy') {
    let apiKey = typedApiKey
    if (!apiKey) {
      const db = getPool()
      const profile = db && profileId
        ? (await getLlmProviderProfiles(db)).find((candidate) => candidate.id === profileId)
        : null
      const override = db ? await getLlmProviderOverride(db, scope) : null
      const extractionOverride = scope === 'translation' && db ? await getLlmProviderOverride(db, 'extraction') : null
      if (provider === 'openai-compatible' || provider === 'abacus-proxy') {
        // The stored key is only ever sent to the endpoint it was saved for —
        // otherwise a typed baseUrl would turn this route into a key leak.
        const sameEndpoint = (url: string) => url.replace(/\/+$/, '') === baseUrl.replace(/\/+$/, '')
        if (profile?.provider === provider && sameEndpoint(profile.baseUrl)) apiKey = profile.apiKey
      } else if (profile?.provider === provider) apiKey = profile.apiKey
      else if (override?.provider === provider) apiKey = override.apiKey
      else if (extractionOverride?.provider === provider) apiKey = extractionOverride.apiKey
    }
    if (provider === 'openai-compatible' || provider === 'abacus-proxy') {
      if (!baseUrl) throw createError({ statusCode: 400, statusMessage: 'baseUrl fehlt.' })
      try {
        return { models: await fetchOpenAiCompatibleModels(baseUrl, apiKey) }
      } catch (err) {
        throw upstreamModelsError(provider === 'abacus-proxy' ? 'Abacus-Proxy' : 'Provider', err)
      }
    }
    if (!apiKey) return { models: [], keyRequired: true }
    try {
      return { models: await fetchGeminiModels(apiKey) }
    } catch (err) {
      throw upstreamModelsError('Gemini-API', err)
    }
  }

  throw createError({ statusCode: 400, statusMessage: `Modell-Liste wird für Provider "${provider}" nicht unterstützt.` })
})
