import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateApiKey, getApiKeyRecord, hashApiKey } from './api-key'
import { getServiceClient } from './supabase'

vi.mock('./supabase', () => ({ getServiceClient: vi.fn() }))

describe('getApiKeyRecord', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubLookup(result: { data: unknown; error: unknown }) {
    vi.stubGlobal('getRequestHeader', () => 'Bearer zvg_test')
    vi.stubGlobal('createError', (input: object) => Object.assign(new Error('api error'), input))
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => result }
    vi.mocked(getServiceClient).mockReturnValue({ from: () => chain } as never)
  }

  it('answers 503, not "unknown key", when the lookup itself fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubLookup({ data: null, error: { message: 'connection refused' } })
    await expect(getApiKeyRecord({} as never)).rejects.toMatchObject({ statusCode: 503 })
  })

  it('returns null for an unknown key', async () => {
    stubLookup({ data: null, error: null })
    await expect(getApiKeyRecord({} as never)).resolves.toBeNull()
  })
})

describe('generateApiKey', () => {
  it('returns a plaintext key whose hash round-trips through hashApiKey', () => {
    const { plaintext, hash } = generateApiKey()
    expect(hashApiKey(plaintext)).toBe(hash)
  })

  it('derives the prefix from the first 8 chars of the plaintext', () => {
    const { plaintext, prefix } = generateApiKey()
    expect(prefix).toBe(plaintext.slice(0, 8))
    expect(prefix).toHaveLength(8)
  })

  it('produces distinct keys on each call', () => {
    const a = generateApiKey()
    const b = generateApiKey()
    expect(a.plaintext).not.toBe(b.plaintext)
    expect(a.hash).not.toBe(b.hash)
  })

  it('hashes different plaintexts to different hashes', () => {
    const a = generateApiKey()
    const b = generateApiKey()
    expect(hashApiKey(a.plaintext)).not.toBe(hashApiKey(b.plaintext))
  })
})
