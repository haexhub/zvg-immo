import { describe, expect, it } from 'vitest'
import { buildLlmProfilesBody, canSelectBatch, keepsStoredKey, llmProfileState, llmProfileToForm, newLlmProfileForm, supportsBatch, type LlmProfile } from './llm-profile-form'

function profile(overrides: Partial<LlmProfile> = {}): LlmProfile {
  return {
    id: 'a', name: 'Gemini', provider: 'gemini-native', baseUrl: 'https://g.example', model: 'flash',
    executionMode: 'batch', apiKeySet: true, apiKeyMissing: false, ...overrides,
  }
}

describe('buildLlmProfilesBody', () => {
  it('replaces only the edited profile and sends no key for the others', () => {
    const stored = [profile(), profile({ id: 'b', name: 'Router', provider: 'openrouter' })]
    const form = { ...llmProfileToForm(stored[1]!), name: ' Neu ', apiKey: 'secret' }
    const { profiles } = buildLlmProfilesBody(stored, form, true)
    expect(profiles).toEqual([
      { id: 'a', name: 'Gemini', provider: 'gemini-native', baseUrl: 'https://g.example', model: 'flash', executionMode: 'batch' },
      { id: 'b', name: 'Neu', provider: 'openrouter', baseUrl: 'https://g.example', model: 'flash', executionMode: 'batch', apiKey: 'secret' },
    ])
  })

  it('appends a new profile and falls back to the provider as its name', () => {
    const { profiles } = buildLlmProfilesBody([profile()], newLlmProfileForm(), true)
    expect(profiles).toHaveLength(2)
    expect(profiles[1]).toMatchObject({ name: 'gemini-native', executionMode: 'sync' })
    expect(profiles[1]).not.toHaveProperty('apiKey')
  })

  it('clears the key on request, unless a new one was typed, and drops batch where it is not allowed', () => {
    const stored = [profile()]
    const form = { ...llmProfileToForm(stored[0]!), clearApiKey: true }
    expect(buildLlmProfilesBody(stored, form, false).profiles[0]).toMatchObject({ apiKey: '', executionMode: 'sync' })
    expect(buildLlmProfilesBody(stored, { ...form, apiKey: 'typed' }, false).profiles[0]).toMatchObject({ apiKey: 'typed' })
  })
})

describe('keepsStoredKey', () => {
  it('holds for the same provider and host only', () => {
    const stored = { provider: 'openai-compatible' as const, baseUrl: 'https://api.example/v1' }
    expect(keepsStoredKey(stored, { ...stored, baseUrl: 'https://api.example/v2/' })).toBe(true)
    expect(keepsStoredKey(stored, { ...stored, baseUrl: 'https://other.example/v1' })).toBe(false)
    expect(keepsStoredKey(stored, { ...stored, provider: 'openrouter' })).toBe(false)
    expect(keepsStoredKey({ ...stored, baseUrl: 'x' }, { ...stored, baseUrl: 'x' })).toBe(true)
  })
})

describe('batch mode', () => {
  it('depends on provider and endpoint', () => {
    expect(supportsBatch({ provider: 'abacus-proxy', baseUrl: '' })).toBe(false)
    expect(supportsBatch({ provider: 'openai-compatible', baseUrl: 'https://api.openai.com/v1/' })).toBe(true)
    expect(supportsBatch({ provider: 'openai-compatible', baseUrl: 'https://other.example/v1' })).toBe(false)
  })

  it('needs a key that is still there after saving, except for Gemini', () => {
    const router = llmProfileToForm(profile({ provider: 'openrouter' }))
    expect(canSelectBatch(router, true, false)).toBe(true)
    expect(canSelectBatch({ ...router, clearApiKey: true }, true, false)).toBe(false)
    expect(canSelectBatch({ ...router, apiKey: 'typed' }, false, false)).toBe(true)
    expect(canSelectBatch(llmProfileToForm(profile()), false, false)).toBe(true)
    expect(canSelectBatch(llmProfileToForm(profile()), true, true)).toBe(false)
  })
})

describe('llmProfileState', () => {
  it('shows the sign-in for subscriptions and the key for all others', () => {
    const claude = profile({ provider: 'claude-proxy', apiKeySet: false })
    expect(llmProfileState(claude, {})).toBe('signInUnknown')
    expect(llmProfileState(claude, { 'claude-proxy': false })).toBe('signedOut')
    expect(llmProfileState(claude, { 'claude-proxy': true })).toBe('signedIn')
    expect(llmProfileState(profile(), {})).toBe('keySet')
    expect(llmProfileState(profile({ apiKeySet: false }), {})).toBe('noKey')
    expect(llmProfileState(profile({ apiKeySet: false, apiKeyMissing: true }), {})).toBe('keyMissing')
  })
})
