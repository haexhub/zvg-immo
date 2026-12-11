// Thin wrapper around haex-abacus-proxy's /setup/* endpoints (the Abacus.AI
// counterpart of claude-proxy.ts). The bearer token stays server-side; errors
// are normalized to createError() with a sanitized message.

const PROXY_TIMEOUT_MS = 20_000

function readProxyConfig(): { baseUrl: string; token: string } {
  const config = useRuntimeConfig()
  const baseUrl = String(config.abacusProxyUrl ?? '').trim()
  const token = String(config.abacusProxySetupToken ?? '').trim()
  if (!baseUrl) {
    throw createError({ statusCode: 503, statusMessage: 'Abacus-Proxy ist auf diesem Server nicht konfiguriert.' })
  }
  if (!token) {
    throw createError({ statusCode: 503, statusMessage: 'Setup-Token des Abacus-Proxys ist nicht konfiguriert.' })
  }
  return { baseUrl: baseUrl.replace(/\/$/, ''), token }
}

/** The proxy answers `{ error: { message } }`; never forward fetch internals
 *  (URL, container name) to the browser. */
export function extractAbacusProxyMessage(err: unknown): string {
  const e = err as { data?: { error?: { message?: unknown } }; statusMessage?: unknown }
  const message = e.data?.error?.message
  if (typeof message === 'string' && message) return message
  return 'Proxy nicht erreichbar.'
}

export async function callAbacusSetup<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const { baseUrl, token } = readProxyConfig()
  try {
    return (await $fetch(`${baseUrl}/setup${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      body,
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    })) as T
  } catch (err) {
    // 401/403 = our setup token was rejected: an upstream misconfiguration,
    // not the admin's session — forwarding it would log the admin out.
    const upstream = (err as { statusCode?: number }).statusCode ?? 502
    const status = upstream === 401 || upstream === 403 ? 502 : upstream
    console.warn(`[abacus-proxy] ${method} /setup${path} failed (${upstream}): ${(err as Error).message}`)
    throw createError({
      statusCode: status,
      statusMessage: `Abacus-Proxy: ${extractAbacusProxyMessage(err)}`,
      cause: err,
    })
  }
}
