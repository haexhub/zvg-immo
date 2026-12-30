import { getPool } from '~/server/utils/db'
import { hostLimiter } from '~/server/utils/host-limiter'
import { persistHostPauses } from '~/server/utils/host-pause-store'

export default defineNitroPlugin(() => {
  globalThis.fetch = hostLimiter.wrap(globalThis.fetch)
  // Not awaited: the boot tasks that reach a portal start seconds later.
  const db = getPool()
  if (db) void persistHostPauses(hostLimiter, db)
})
