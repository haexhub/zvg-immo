import { getBoeState } from '~/server/crawlers/boe/fetch'
import { hostLimiter } from '~/server/utils/host-limiter'
import { listHostPauses } from '~/server/utils/host-pause-list'

export default defineEventHandler(() => listHostPauses(hostLimiter.snapshot(), getBoeState))
