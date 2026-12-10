import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

describe('fetchOpenRouterModels', () => {
  async function importModule() {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    return import('./models.post')
  }

  it('requests only structured_outputs-capable models and maps them', async () => {
    const { fetchOpenRouterModels } = await importModule()
    const fetchMock = vi.fn().mockResolvedValue({
      data: [
        { id: 'openai/gpt-oss-120b', name: 'GPT OSS 120B' },
        { id: 'no-label/model', name: undefined },
      ],
    })
    vi.stubGlobal('$fetch', fetchMock)

    const models = await fetchOpenRouterModels('https://openrouter.ai/api/v1')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/models',
      expect.objectContaining({ query: { supported_parameters: 'structured_outputs' } }),
    )
    expect(models).toEqual([
      { id: 'openai/gpt-oss-120b', label: 'GPT OSS 120B' },
      { id: 'no-label/model', label: 'no-label/model' },
    ])
  })

  it('strips a trailing slash from the base URL before appending /models', async () => {
    const { fetchOpenRouterModels } = await importModule()
    const fetchMock = vi.fn().mockResolvedValue({ data: [] })
    vi.stubGlobal('$fetch', fetchMock)

    await fetchOpenRouterModels('https://openrouter.ai/api/v1/')

    expect(fetchMock).toHaveBeenCalledWith('https://openrouter.ai/api/v1/models', expect.anything())
  })
})

describe('fetchOpenAiCompatibleModels', () => {
  async function importModule() {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    return import('./models.post')
  }

  it('lists {baseUrl}/models with the bearer key and prefers display_name', async () => {
    const { fetchOpenAiCompatibleModels } = await importModule()
    const fetchMock = vi.fn().mockResolvedValue({
      data: [{ id: 'route-llm', display_name: 'RouteLLM' }, { id: 'gpt-5.5' }, { display_name: 'no id' }],
    })
    vi.stubGlobal('$fetch', fetchMock)

    const models = await fetchOpenAiCompatibleModels('https://routellm.abacus.ai/v1/', 'k')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://routellm.abacus.ai/v1/models',
      expect.objectContaining({ headers: { authorization: 'Bearer k' } }),
    )
    expect(models).toEqual([
      { id: 'route-llm', label: 'RouteLLM' },
      { id: 'gpt-5.5', label: 'gpt-5.5' },
    ])
  })

  it('sends no authorization header without a key', async () => {
    const { fetchOpenAiCompatibleModels } = await importModule()
    const fetchMock = vi.fn().mockResolvedValue({ data: [] })
    vi.stubGlobal('$fetch', fetchMock)

    await fetchOpenAiCompatibleModels('https://x.test/v1', '')

    expect(fetchMock.mock.calls[0]?.[1].headers).toBeUndefined()
  })
})

describe('/api/settings/llm-provider/models POST abacus-proxy', () => {
  it('lists the proxy models without a key and never needs one stored', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('readBody', async () => ({ provider: 'abacus-proxy', baseUrl: 'http://haex-abacus-proxy:8080/v1' }))
    vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => Object.assign(new Error(input.statusMessage), input))
    const fetchMock = vi.fn().mockResolvedValue({ data: [{ id: 'ROUTE_LLM_LOW', display_name: 'ROUTE_LLM_LOW' }] })
    vi.stubGlobal('$fetch', fetchMock)
    vi.doMock('~/server/utils/db', () => ({ getPool: () => null }))
    const handler = (await import('./models.post')).default as unknown as (event: unknown) => Promise<unknown>

    await expect(handler({})).resolves.toEqual({ models: [{ id: 'ROUTE_LLM_LOW', label: 'ROUTE_LLM_LOW' }] })
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://haex-abacus-proxy:8080/v1/models')
  })
})

describe('/api/settings/llm-provider/models POST upstream failures', () => {
  async function importHandler(body: Record<string, unknown>) {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('readBody', async () => body)
    vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string; cause?: unknown }) => Object.assign(new Error(input.statusMessage), input))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    return (await import('./models.post')).default as unknown as (event: unknown) => Promise<unknown>
  }

  it('reports a rejected API key as such, keeps the cause and stays 502', async () => {
    const upstream = Object.assign(new Error('Forbidden'), { statusCode: 403 })
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(upstream))
    const handler = await importHandler({ provider: 'gemini-native', apiKey: 'bad-key' })

    await expect(handler({})).rejects.toMatchObject({
      statusCode: 502,
      statusMessage: expect.stringContaining('API-Key abgelehnt'),
      cause: upstream,
    })
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Gemini-API'), upstream)
  })

  it('keeps the "not reachable" message for transport errors without a status', async () => {
    const upstream = new TypeError('fetch failed')
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(upstream))
    const handler = await importHandler({ provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1' })

    await expect(handler({})).rejects.toMatchObject({
      statusCode: 502,
      statusMessage: expect.stringContaining('OpenRouter nicht erreichbar'),
      cause: upstream,
    })
  })
})
