import { callAbacusSetup } from '../../../utils/abacus-proxy'

export interface AbacusSetupStatus {
  state: 'idle' | 'awaiting-confirmation' | 'done' | 'error'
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
  return callAbacusSetup<AbacusSetupStatus>('GET', '/status')
})
