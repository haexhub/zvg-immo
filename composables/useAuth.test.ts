import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const resetPasswordForEmail = vi.fn()
const updateUser = vi.fn()
const getSession = vi.fn()

vi.mock('~/lib/supabase-client', () => ({
  getSupabaseClient: () => ({
    auth: {
      resetPasswordForEmail,
      updateUser,
      getSession,
      onAuthStateChange: vi.fn(),
    },
  }),
}))

beforeEach(() => {
  resetPasswordForEmail.mockReset().mockResolvedValue({ error: null })
  updateUser.mockReset().mockResolvedValue({ error: null })
  getSession.mockReset().mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } })
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('window', { location: { origin: 'https://zvg.example' } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useAuth password reset', () => {
  it('mails the recovery link back to /reset-password on this origin', async () => {
    const { useAuth } = await import('./useAuth')
    const { error } = await useAuth().requestPasswordReset('a@b.de')

    expect(error).toBeNull()
    expect(resetPasswordForEmail).toHaveBeenCalledWith('a@b.de', {
      redirectTo: 'https://zvg.example/reset-password',
    })
  })

  it('updates the password only when the current session matches the recovery user', async () => {
    const { useAuth } = await import('./useAuth')
    await useAuth().updatePassword('neues-passwort', 'user-1')

    expect(updateUser).toHaveBeenCalledWith({ password: 'neues-passwort' })
  })

  it('rejects a password update when the browser session changed accounts', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'user-2' } } } })
    const { useAuth } = await import('./useAuth')
    const { error } = await useAuth().updatePassword('neues-passwort', 'user-1')

    expect(error).toBeInstanceOf(Error)
    expect(updateUser).not.toHaveBeenCalled()
  })
})
