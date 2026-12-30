// What leaves the browser for the self-hosted Umami instance. Search filters
// (including the visitor's own position) and reset tokens stay out of it.

const UNTRACKED_PREFIXES = ['/settings', '/admin', '/reset-password']

export function isTrackedPath(path: string): boolean {
  return !UNTRACKED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}

/** Keeps only campaign (`utm_*`) parameters. Accepts app paths and absolute referrers. */
export function toAnalyticsUrl(value: string): string {
  if (!value) return ''
  const relative = value.startsWith('/')
  const url = new URL(value, 'http://localhost')
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith('utm_')) url.searchParams.delete(key)
  }
  url.hash = ''
  return relative ? `${url.pathname}${url.search}` : url.href
}
