import type { Pool } from 'pg'
import { expect, it } from 'vitest'
import { queryText } from '~/test-support/drizzle-query'
import { setLlmProviderProfileSettings, type LlmProviderProfileInput } from './app-settings'

/** Holds app_settings rows; only the queries a profile save issues. */
function fakePool(initial: Record<string, unknown> = {}): Pool {
  const rows = new Map(Object.entries(initial))
  const query = async (queryArg: unknown, params: unknown[] = []) => {
    const text = queryText(queryArg).trim().toLowerCase()
    const key = params[0] as string
    if (text.startsWith('select "value" from "app_settings"')) return { rows: rows.has(key) ? [[rows.get(key)]] : [] }
    if (text.startsWith('insert into "app_settings"')) rows.set(key, JSON.parse(params[1] as string))
    return { rows: [] }
  }
  // Drizzle recognises a pool by its constructor name before calling connect().
  function MockPool() {}
  return Object.assign(new (MockPool as unknown as new () => object)(), {
    query, connect: async () => ({ query, release: () => undefined }),
  }) as unknown as Pool
}

const gemini = (id: string): LlmProviderProfileInput => ({
  id, name: id, provider: 'gemini-native', baseUrl: 'https://generativelanguage.googleapis.com', model: 'flash', executionMode: 'sync',
})

it('lets an untouched keyless profile stay while another one is saved', async () => {
  const db = fakePool({ llm_provider_profiles: [gemini('a'), gemini('b')].map((profile) => ({ ...profile, apiKey: '' })) })
  const { profiles } = await setLlmProviderProfileSettings(db, [{ ...gemini('a'), apiKey: 'secret' }, gemini('b')], {})
  expect(profiles.map((profile) => profile.apiKey)).toEqual(['secret', ''])
})

it('keeps a stored key on the same host only', async () => {
  const profile: LlmProviderProfileInput = { ...gemini('a'), provider: 'openai-compatible', baseUrl: 'http://one:8080/v1' }
  const db = fakePool({ llm_provider_profiles: [{ ...profile, apiKey: 'secret' }] })
  const samePlace = await setLlmProviderProfileSettings(db, [{ ...profile, baseUrl: 'http://one:8080/v2' }], {})
  expect(samePlace.profiles[0]!.apiKey).toBe('secret')
  const moved = await setLlmProviderProfileSettings(db, [{ ...profile, baseUrl: 'http://two:8080/v1' }], {})
  expect(moved.profiles[0]!.apiKey).toBe('')
})
