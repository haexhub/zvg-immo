import { expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { deleteLlmProviderProfile } from './app-settings-llm'
import { readSetting, upsertSetting } from './app-settings-store'

vi.mock('./app-settings-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./app-settings-store')>()),
  readSetting: vi.fn(),
  upsertSetting: vi.fn(),
}))

it('deletes a profile while another stored profile lacks its API key', async () => {
  const profile = (id: string) => ({
    id, name: id, provider: 'gemini-native', baseUrl: 'https://generativelanguage.googleapis.com',
    model: 'gemini-flash-latest', executionMode: 'sync', apiKey: '',
  })
  vi.mocked(readSetting).mockImplementation(async (_db, key) =>
    key === 'llm_provider_profiles' ? { value: [profile('a'), profile('b')] } : undefined)
  // drizzle takes its connect-and-release transaction branch for a client whose
  // constructor name contains "Pool".
  class FakePool {
    query = vi.fn(async () => ({ rows: [], rowCount: 0 }))
    connect = vi.fn(async () => ({ query: this.query, release: vi.fn() }))
  }

  const result = await deleteLlmProviderProfile(new FakePool() as unknown as Pool, 'a')

  expect(result.profiles.map(({ id }) => id)).toEqual(['b'])
  expect(upsertSetting).toHaveBeenCalledWith(expect.anything(), 'llm_provider_profiles', [expect.objectContaining({ id: 'b' })])
})
