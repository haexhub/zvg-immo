<script setup lang="ts">
defineProps<{
  pending: boolean
  error: string | null
}>()

const password = defineModel<string>('password', { required: true })
const emit = defineEmits<{ submit: [] }>()
</script>

<template>
  <ShadcnCard class="mx-auto max-w-sm">
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.login.title') }}</ShadcnCardTitle>
    </ShadcnCardHeader>
    <ShadcnCardContent class="space-y-4">
      <p class="text-sm text-muted-foreground">{{ $t('settings.login.protected') }}</p>
      <form class="space-y-3" @submit.prevent="emit('submit')">
        <ShadcnInput
          v-model="password"
          type="password"
          autocomplete="current-password"
          :placeholder="$t('settings.login.passwordPlaceholder')"
          :disabled="pending"
        />
        <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
        <ShadcnButton type="submit" class="w-full" :disabled="pending || !password">
          {{ pending ? $t('settings.login.submitting') : $t('settings.login.submit') }}
        </ShadcnButton>
      </form>
    </ShadcnCardContent>
  </ShadcnCard>
</template>
