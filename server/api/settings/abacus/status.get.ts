import { callAbacusSetup } from '../../../utils/abacus-proxy'

export interface AbacusSetupStatus {
  state: 'unconfigured' | 'idle' | 'awaiting-confirmation' | 'done' | 'error'
  email: string | null
  verificationUri: string | null
  userCode: string | null
  errorMessage: string | null
  startedAt: number | null
  expiresAt: number | null
  loggedIn: boolean
  account: { name: string | null; email: string | null; org: string | null } | null
}

export default defineEventHandler(async () => {
  const config = useRuntimeConfig()
  if (!String(config.abacusProxyUrl ?? '').trim() || !String(config.abacusProxySetupToken ?? '').trim()) {
    return {
      state: 'unconfigured',
      email: null,
      verificationUri: null,
      userCode: null,
      errorMessage: null,
      startedAt: null,
      expiresAt: null,
      loggedIn: false,
      account: null,
    } satisfies AbacusSetupStatus
  }

  return callAbacusSetup<AbacusSetupStatus>('GET', '/status')
})
