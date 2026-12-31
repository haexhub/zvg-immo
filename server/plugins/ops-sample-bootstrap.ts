// Measures once after startup, so /settings/dashboard does not stay empty
// until the next full hour.

import { untilMigrated } from '../utils/exclusive-task'

export default defineNitroPlugin(() => {
  if (process.env.ZVG_SKIP_BOOT_TASKS) return
  setTimeout(() => {
    void (async () => {
      await untilMigrated()
      await runTask('ops-sample')
    })().catch((err: unknown) => {
      console.error('[ops-sample-bootstrap] failed:', (err as Error).message)
    })
  }, 90_000)
})
