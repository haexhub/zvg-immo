<script setup lang="ts">
useSeoMeta({ robots: 'noindex, nofollow' })

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { signIn, resendConfirmation } = useAuth()

const email = ref('')
const password = ref('')
const error = ref('')
const pending = ref(false)
const unconfirmed = ref(false)
const resendPending = ref(false)
const resendDone = ref(false)

function redirectTarget(): string {
  const target = route.query.redirect
  const raw = Array.isArray(target) ? target[0] : target
  return raw && raw.startsWith('/') ? raw : '/search'
}

async function onSubmit(): Promise<void> {
  error.value = ''
  unconfirmed.value = false
  resendDone.value = false
  pending.value = true
  const { error: signInError } = await signIn(email.value, password.value)
  pending.value = false
  if (signInError) {
    if ('code' in signInError && signInError.code === 'email_not_confirmed') {
      unconfirmed.value = true
    } else {
      error.value = signInError.message
    }
    return
  }
  router.push(redirectTarget())
}

async function onResend(): Promise<void> {
  resendPending.value = true
  error.value = ''
  const { error: resendError } = await resendConfirmation(email.value)
  resendPending.value = false
  if (resendError) {
    error.value = resendError.message
    return
  }
  resendDone.value = true
}
</script>

<template>
  <main class="min-h-[calc(100vh-var(--spacing)*16)] flex items-center justify-center px-4">
    <form class="w-full max-w-sm space-y-4" @submit.prevent="onSubmit">
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('auth.login.title') }}</h1>
      <div class="space-y-1">
        <ShadcnLabel for="email">{{ $t('auth.email') }}</ShadcnLabel>
        <ShadcnInput
          id="email"
          v-model="email"
          type="email"
          required
          autocomplete="email"
        />
      </div>
      <div class="space-y-1">
        <ShadcnLabel for="password">{{ $t('auth.password') }}</ShadcnLabel>
        <ShadcnInput
          id="password"
          v-model="password"
          type="password"
          required
          autocomplete="current-password"
        />
        <NuxtLink to="/forgot-password" class="text-xs text-primary hover:underline">{{ $t('auth.login.forgotLink') }}</NuxtLink>
      </div>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <div v-if="unconfirmed" class="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
        <p role="alert" class="text-destructive">{{ $t('auth.login.emailNotConfirmed') }}</p>
        <p v-if="resendDone" class="text-success">{{ $t('auth.login.resendSent') }}</p>
        <ShadcnButton v-else type="button" variant="outline" size="sm" :disabled="resendPending" @click="onResend">
          {{ t('auth.login.resendConfirmation') }}
        </ShadcnButton>
      </div>
      <ShadcnButton type="submit" :disabled="pending" class="w-full">
        {{ pending ? $t('auth.login.submitting') : $t('auth.login.submit') }}
      </ShadcnButton>
      <p class="text-sm text-muted-foreground">
        {{ $t('auth.login.noAccount') }}
        <NuxtLink :to="`/signup?redirect=${encodeURIComponent(redirectTarget())}`" class="text-primary hover:underline">{{ $t('auth.login.signupLink') }}</NuxtLink>
      </p>
    </form>
  </main>
</template>
