import { platforms } from '~/server/crawlers/registry'

interface RunSelection {
  country?: string
  platform?: string
  identities?: { platform: string }[]
}

/** The countries a run must have to itself; null when it may touch any. */
export function lockScope({ country, platform, identities }: RunSelection): string[] | null {
  if (country && !identities?.length) return [country.trim().toLowerCase()]
  const named = identities?.length ? identities.map((i) => i.platform) : platform ? [platform] : []
  // Platforms no longer registered name no country: better alone than unguarded.
  const countries = [...new Set(named.flatMap((id) => platforms.find((p) => p.id === id)?.country ?? []))]
  return countries.length > 0 ? countries : null
}
