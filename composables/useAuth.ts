// First composable in this project. Wraps the browser Supabase client
// (lib/supabase-client.ts) in a reactive `user` state shared across every
// component via useState, so AuthStatus/login/signup all see the same
// session without re-fetching it.

import type { User } from '@supabase/supabase-js'
import { getSupabaseClient } from '~/lib/supabase-client'

export function useAuth() {
  const user = useState<User | null>('supabase-user', () => null)
  const ready = useState('supabase-auth-ready', () => false)
  const recoveryUserId = useState<string | null>('supabase-recovery-user-id', () => null)

  function init(): void {
    // Session persistence relies on browser storage — skip entirely during
    // SSR so it runs exactly once, on the client after hydration.
    if (ready.value || import.meta.server) return
    ready.value = true
    const client = getSupabaseClient()
    if (!client) return
    client.auth.getSession().then(({ data }) => {
      user.value = data.session?.user ?? null
    })
    client.auth.onAuthStateChange((event, session) => {
      user.value = session?.user ?? null
      if (event === 'PASSWORD_RECOVERY' && session) {
        recoveryUserId.value = session.user.id
      }
    })
  }

  async function signUp(email: string, password: string) {
    const client = getSupabaseClient()
    if (!client) return { error: new Error('Supabase ist nicht konfiguriert.') }
    const { error } = await client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${window.location.origin}/account` },
    })
    return { error }
  }

  // Re-sends the signup confirmation mail, e.g. after a login attempt fails
  // with error.code === 'email_not_confirmed'.
  async function resendConfirmation(email: string) {
    const client = getSupabaseClient()
    if (!client) return { error: new Error('Supabase ist nicht konfiguriert.') }
    const { error } = await client.auth.resend({ type: 'signup', email })
    return { error }
  }

  async function signIn(email: string, password: string) {
    const client = getSupabaseClient()
    if (!client) return { error: new Error('Supabase ist nicht konfiguriert.') }
    const { error } = await client.auth.signInWithPassword({ email, password })
    return { error }
  }

  // Mails a recovery link. The link lands on /reset-password with a recovery
  // session in the URL; GoTrue answers identically for unknown addresses, so
  // callers must not treat success as proof that the account exists.
  async function requestPasswordReset(email: string) {
    const client = getSupabaseClient()
    if (!client) return { error: new Error('Supabase ist nicht konfiguriert.') }
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    return { error }
  }

  // Sets a new password for the current (recovery) session.
  async function updatePassword(password: string, expectedUserId: string) {
    const client = getSupabaseClient()
    if (!client) return { error: new Error('Supabase ist nicht konfiguriert.') }
    const { data: { session } } = await client.auth.getSession()
    if (!session || session.user.id !== expectedUserId) {
      const error = new Error('Der Wiederherstellungslink ist ungültig. Bitte fordere einen neuen an.')
      error.name = 'RecoverySessionMismatchError'
      return { error }
    }
    const { error } = await client.auth.updateUser({ password })
    return { error }
  }

  async function signOut() {
    const client = getSupabaseClient()
    if (!client) return
    await client.auth.signOut()
    user.value = null
  }

  init()

  return { user, signUp, signIn, signOut, resendConfirmation, requestPasswordReset, updatePassword, recoveryUserId }
}
