<script setup lang="ts">
useSeoMeta({ robots: 'noindex, nofollow' })

const { requestPasswordReset } = useAuth()

const email = ref('')
const error = ref('')
const pending = ref(false)
const done = ref(false)

async function onSubmit(): Promise<void> {
  error.value = ''
  pending.value = true
  const { error: resetError } = await requestPasswordReset(email.value)
  pending.value = false
  if (resetError && (!('code' in resetError) || resetError.code !== 'over_email_send_rate_limit')) {
    error.value = resetError.message
    return
  }
  // Same message whether or not the address has an account (no enumeration).
  done.value = true
}
</script>

<template>
  <main class="min-h-[calc(100vh-var(--spacing)*16)] flex items-center justify-center px-4">
    <div v-if="done" class="w-full max-w-sm space-y-4 text-center">
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('auth.forgot.title') }}</h1>
      <p class="text-sm text-success">{{ $t('auth.forgot.done') }}</p>
      <NuxtLink to="/login" class="text-sm text-primary hover:underline">{{ $t('auth.forgot.backToLogin') }}</NuxtLink>
    </div>
    <form v-else class="w-full max-w-sm space-y-4" @submit.prevent="onSubmit">
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('auth.forgot.title') }}</h1>
      <p class="text-sm text-muted-foreground">{{ $t('auth.forgot.intro') }}</p>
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
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <ShadcnButton type="submit" :disabled="pending" class="w-full">
        {{ pending ? $t('auth.forgot.submitting') : $t('auth.forgot.submit') }}
      </ShadcnButton>
      <NuxtLink to="/login" class="text-sm text-primary hover:underline">{{ $t('auth.forgot.backToLogin') }}</NuxtLink>
    </form>
  </main>
</template>
