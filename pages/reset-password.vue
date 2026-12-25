<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import { getSupabaseClient } from '~/lib/supabase-client'

useSeoMeta({ robots: 'noindex, nofollow' })

const router = useRouter()
const { t } = useI18n()
const { updatePassword, recoveryUserId } = useAuth()

const password = ref('')
const confirm = ref('')
const error = ref('')
const pending = ref(false)
const done = ref(false)
// 'checking' until the Supabase client has consumed the recovery token from
// the URL hash (implicit flow) and either produced a session or not.
const state = ref<'checking' | 'ready' | 'invalid'>('checking')
let disposed = false
let redirectTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribeAuth = () => {}

onBeforeUnmount(() => {
  disposed = true
  unsubscribeAuth()
  if (redirectTimer) clearTimeout(redirectTimer)
})

function acceptRecoverySession(userId: string): void {
  recoveryUserId.value = userId
  state.value = 'ready'
}

onMounted(async () => {
  const client = getSupabaseClient()
  if (!client) {
    state.value = 'invalid'
    return
  }
  // Expired/used links come back as #error=...&error_code=otp_expired.
  if (new URLSearchParams(window.location.hash.slice(1)).has('error')) {
    state.value = 'invalid'
    return
  }
  const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
    if (!disposed && event === 'PASSWORD_RECOVERY' && session) acceptRecoverySession(session.user.id)
  })
  unsubscribeAuth = () => subscription.unsubscribe()
  // The client parses the hash during its own initialisation; getSession()
  // resolves only after that finished, so a missing session here is final.
  const { data } = await client.auth.getSession()
  if (disposed) return
  if (data.session && recoveryUserId.value === data.session.user.id) state.value = 'ready'
  else if (state.value === 'checking') state.value = 'invalid'
})

async function onSubmit(): Promise<void> {
  error.value = ''
  if (password.value !== confirm.value) {
    error.value = t('auth.reset.mismatch')
    return
  }
  const expectedUserId = recoveryUserId.value
  if (!expectedUserId) {
    state.value = 'invalid'
    return
  }
  pending.value = true
  const { error: updateError } = await updatePassword(password.value, expectedUserId)
  if (disposed) return
  pending.value = false
  if (updateError) {
    error.value = updateError.message
    if (updateError.name === 'RecoverySessionMismatchError') state.value = 'invalid'
    return
  }
  done.value = true
  redirectTimer = setTimeout(() => router.push('/account'), 1500)
}
</script>

<template>
  <main class="min-h-[calc(100vh-var(--spacing)*16)] flex items-center justify-center px-4">
    <p v-if="state === 'checking'" class="text-sm text-muted-foreground">{{ $t('auth.reset.checking') }}</p>
    <div v-else-if="state === 'invalid'" class="w-full max-w-sm space-y-4 text-center">
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('auth.reset.title') }}</h1>
      <p role="alert" class="text-sm text-destructive">{{ $t('auth.reset.invalidLink') }}</p>
      <NuxtLink to="/forgot-password" class="text-sm text-primary hover:underline">{{ $t('auth.reset.requestNew') }}</NuxtLink>
    </div>
    <div v-else-if="done" class="w-full max-w-sm space-y-4 text-center">
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('auth.reset.title') }}</h1>
      <p class="text-sm text-success">{{ $t('auth.reset.done') }}</p>
    </div>
    <form v-else class="w-full max-w-sm space-y-4" @submit.prevent="onSubmit">
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('auth.reset.title') }}</h1>
      <div class="space-y-1">
        <ShadcnLabel for="password">{{ $t('auth.reset.newPassword') }}</ShadcnLabel>
        <ShadcnInput
          id="password"
          v-model="password"
          type="password"
          required
          minlength="6"
          autocomplete="new-password"
        />
      </div>
      <div class="space-y-1">
        <ShadcnLabel for="confirm">{{ $t('auth.reset.confirmPassword') }}</ShadcnLabel>
        <ShadcnInput
          id="confirm"
          v-model="confirm"
          type="password"
          required
          minlength="6"
          autocomplete="new-password"
        />
      </div>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <ShadcnButton type="submit" :disabled="pending" class="w-full">
        {{ pending ? $t('auth.reset.submitting') : $t('auth.reset.submit') }}
      </ShadcnButton>
    </form>
  </main>
</template>
