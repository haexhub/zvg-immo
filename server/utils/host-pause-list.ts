// The portal pauses the settings overview shows.

import type { HostPauses } from './host-limiter'

export interface HostPauseList {
  pauses: { host: string; until: number }[]
  /** Set when the BOE cooldown could not be read. */
  error: string | null
}

/** Shorter pauses are over before anyone could act on them. */
const MIN_REMAINING_MS = 60_000

export async function listHostPauses(
  pauses: HostPauses,
  readBoe: () => Promise<{ captchaCooldownUntil: number }>,
): Promise<HostPauseList> {
  const byHost = new Map(Object.entries(pauses).map(([host, { until }]) => [host, until]))
  // BOE keeps its CAPTCHA cooldown in a file of its own. A broken one must not
  // hide the other pauses.
  let error: string | null = null
  try {
    const { captchaCooldownUntil } = await readBoe()
    byHost.set('boe.es', Math.max(byHost.get('boe.es') ?? 0, captchaCooldownUntil))
  } catch (err) {
    error = `boe.es: ${(err as Error).message}`
    console.warn(`[host-pauses] BOE state unreadable: ${(err as Error).message}`)
  }
  const listed = [...byHost]
    .map(([host, until]) => ({ host, until }))
    .filter(({ until }) => until - Date.now() > MIN_REMAINING_MS)
  return { pauses: listed, error }
}
