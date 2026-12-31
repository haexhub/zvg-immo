// Keeps the portal pauses of host-limiter.ts in app_settings. Without this a
// deploy asks a portal that has just refused us again right away, which can
// extend the block.

import type { Pool } from 'pg'
import { readSetting, writeSetting } from './app-settings-store'
import type { HostPauses, hostLimiter } from './host-limiter'

const KEY = 'host_pauses'
const RETRY_MS = 30_000

type Limiter = Pick<typeof hostLimiter, 'snapshot' | 'restore' | 'onChange'>

function parsePauses(value: unknown): HostPauses {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(Object.entries(value).filter(([, pause]) =>
    Number.isFinite(pause?.until) && Number.isFinite(pause?.strikes) && Number.isFinite(pause?.forbiddenStrikes)))
}

/** Loads the stored pauses into the limiter and saves every change from then on. */
export function persistHostPauses(limiter: Limiter, db: Pool): Promise<void> {
  let restored = false
  // One write after the other, so an older state never lands last.
  let queue: Promise<void> = Promise.resolve()
  let retry: ReturnType<typeof setTimeout> | undefined

  function sync(write: boolean): Promise<void> {
    queue = queue.then(async () => {
      // Never write before the stored pauses are loaded: that would drop them.
      if (!restored) {
        limiter.restore(parsePauses((await readSetting(db, KEY))?.value))
        restored = true
      }
      if (write) await writeSetting(db, KEY, limiter.snapshot())
    }).catch((err: unknown) => {
      console.warn(`[host-pauses] sync failed: ${(err as Error).message}`)
      // Neither the stored pauses nor a new one may get lost to a database that
      // is briefly unreachable. One timer: a later failure sets the next one.
      clearTimeout(retry)
      retry = setTimeout(() => void sync(true), RETRY_MS)
      retry.unref?.()
    })
    return queue
  }

  limiter.onChange(() => void sync(true))
  return sync(false)
}
