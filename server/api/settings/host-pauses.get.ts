import { getBoeState } from '~/server/crawlers/boe/fetch'
import { hostLimiter } from '~/server/utils/host-limiter'

/** Shorter pauses are over before anyone could act on them. */
const MIN_REMAINING_MS = 60_000

export default defineEventHandler(async () => {
  const pauses = Object.entries(hostLimiter.snapshot()).map(([host, { until }]) => ({ host, until }))
  // BOE keeps its CAPTCHA cooldown in a file of its own.
  pauses.push({ host: 'boe.es', until: (await getBoeState()).captchaCooldownUntil })
  return pauses.filter(({ until }) => until - Date.now() > MIN_REMAINING_MS)
})
