import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const resetPasswordForEmail = vi.fn()
const updateUser = vi.fn()

vi.mock('~/lib/supabase-client', () => ({
  getSupabaseClient: () => ({
    auth: {
      resetPasswordForEmail,
      updateUser,
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: vi.fn(),
    },
  }),
}))

beforeEach(() => {
  resetPasswordForEmail.mockReset().mockResolvedValue({ error: null })
  updateUser.mockReset().mockResolvedValue({ error: null })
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

  it('updates the password of the recovery session', async () => {
    const { useAuth } = await import('./useAuth')
    await useAuth().updatePassword('neues-passwort')

    expect(updateUser).toHaveBeenCalledWith({ password: 'neues-passwort' })
  })
})
