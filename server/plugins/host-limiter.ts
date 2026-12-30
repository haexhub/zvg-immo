import { hostLimiter } from '~/server/utils/host-limiter'

export default defineNitroPlugin(() => {
  globalThis.fetch = hostLimiter.wrap(globalThis.fetch)
})
