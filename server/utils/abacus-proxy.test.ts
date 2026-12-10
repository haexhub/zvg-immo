import { afterEach, describe, expect, it, vi } from 'vitest'

function stubProxy(fetchError: unknown, config: Record<string, string> = { abacusProxyUrl: 'http://proxy:8080/', abacusProxySetupToken: 'token' }) {
  vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => Object.assign(new Error(input.statusMessage), input))
  vi.stubGlobal('useRuntimeConfig', () => config)
  const fetchMock = vi.fn(async () => {
    if (fetchError) throw fetchError
    return { state: 'idle' }
  })
  vi.stubGlobal('$fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.restoreAllMocks()
})

describe('callAbacusSetup', () => {
  it('sends the bearer token to <base>/setup<path> and returns the body', async () => {
    const fetchMock = stubProxy(null)
    const { callAbacusSetup } = await import('./abacus-proxy')

    await expect(callAbacusSetup('POST', '/login', { email: 'a@b.de' })).resolves.toEqual({ state: 'idle' })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://proxy:8080/setup/login',
      expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer token' }, body: { email: 'a@b.de' } }),
    )
  })

  it.each([401, 403])('maps an upstream %i to 502 so the settings session is not expired', async (statusCode) => {
    stubProxy({ statusCode, data: { error: { message: 'Unauthorized.' } } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { callAbacusSetup } = await import('./abacus-proxy')

    await expect(callAbacusSetup('GET', '/status')).rejects.toMatchObject({
      statusCode: 502,
      statusMessage: 'Abacus-Proxy: Unauthorized.',
    })
  })

  it('forwards the proxy message and other statuses; hides fetch internals', async () => {
    stubProxy({ statusCode: 400, data: { error: { message: 'Gültige E-Mail-Adresse erforderlich.' } } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { callAbacusSetup } = await import('./abacus-proxy')
    await expect(callAbacusSetup('POST', '/login')).rejects.toMatchObject({ statusCode: 400, statusMessage: 'Abacus-Proxy: Gültige E-Mail-Adresse erforderlich.' })

    vi.resetModules()
    stubProxy(new Error('[GET] "http://zvg-abacus:8080/setup/status": <no response> fetch failed'))
    const again = await import('./abacus-proxy')
    await expect(again.callAbacusSetup('GET', '/status')).rejects.toMatchObject({
      statusCode: 502,
      statusMessage: 'Abacus-Proxy: Proxy nicht erreichbar.',
    })
  })

  it('answers 503 when url or token is not configured', async () => {
    stubProxy(null, { abacusProxyUrl: '', abacusProxySetupToken: 'x' })
    const { callAbacusSetup } = await import('./abacus-proxy')
    await expect(callAbacusSetup('GET', '/status')).rejects.toMatchObject({ statusCode: 503 })
  })
})
