<script setup lang="ts">
import { ExternalLink, Loader2 } from '@lucide/vue'
import { useSettingsError } from '~/composables/settings/useSettingsError'
import { usePollWhileActive } from '~/composables/settings/usePollWhileActive'
import type { AbacusSetupStatus } from '~/server/api/settings/abacus/status.get'

const { t } = useI18n()
const { normalizeSettingsError } = useSettingsError()

const status = ref<AbacusSetupStatus | null>(null)
const email = ref('')
const actionPending = ref(false)
const abacusError = ref<string | null>(null)
const isActiveFlow = computed(() => status.value?.state === 'awaiting-confirmation')

async function refreshStatus(): Promise<void> {
  try {
    status.value = await $fetch<AbacusSetupStatus>('/api/settings/abacus/status', { cache: 'no-store' })
    abacusError.value = null
  } catch (err) {
    abacusError.value = normalizeSettingsError(err, t('settings.abacus.statusUnreachable'))
  }
}

async function runAction(path: 'login' | 'reset' | 'logout', fallbackKey: string): Promise<void> {
  abacusError.value = null
  actionPending.value = true
  try {
    await $fetch(`/api/settings/abacus/${path}`, {
      method: 'POST',
      ...(path === 'login' ? { body: { email: email.value.trim() } } : {}),
    })
    await refreshStatus()
  } catch (err) {
    abacusError.value = normalizeSettingsError(err, t(fallbackKey))
  } finally {
    actionPending.value = false
  }
}

const { start: startPolling, stop: stopPolling } = usePollWhileActive(
  () => isActiveFlow.value,
  refreshStatus,
  { intervalMs: 3000 },
)

watch(isActiveFlow, (active) => {
  if (active) startPolling()
  else stopPolling()
})

onMounted(refreshStatus)
</script>

<template>
  <div class="border-t pt-4 space-y-4">
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-semibold">{{ $t('settings.abacus.title') }}</h3>
      <ShadcnButton v-if="status?.loggedIn" type="button" variant="ghost" size="sm" :disabled="actionPending" @click="runAction('logout', 'settings.abacus.logoutError')">
        {{ $t('settings.abacus.logout') }}
      </ShadcnButton>
    </div>
    <p class="text-sm text-muted-foreground">{{ $t('settings.abacus.description') }}</p>

    <p v-if="!status && !abacusError" class="text-sm text-muted-foreground">{{ $t('settings.abacus.loadingStatus') }}</p>
    <ShadcnButton v-else-if="!status" type="button" variant="outline" size="sm" @click="refreshStatus">
      {{ $t('settings.abacus.retry') }}
    </ShadcnButton>

    <template v-else>
      <p v-if="status.state === 'unconfigured'" class="text-sm text-muted-foreground">
        {{ $t('settings.abacus.unconfigured') }}
      </p>
      <ShadcnButton v-if="abacusError" type="button" variant="outline" size="sm" @click="refreshStatus">
        {{ $t('settings.abacus.retry') }}
      </ShadcnButton>
      <div v-if="status.state === 'awaiting-confirmation'" class="space-y-4">
        <div class="space-y-2">
          <p class="text-sm">{{ $t('settings.abacus.step1') }}</p>
          <ShadcnButton v-if="status.verificationUri" as-child variant="outline" size="sm">
            <a :href="status.verificationUri" target="_blank" rel="noopener">
              <ExternalLink class="h-4 w-4" />
              {{ $t('settings.abacus.openVerification') }}
            </a>
          </ShadcnButton>
        </div>
        <div class="space-y-1">
          <p class="text-sm">{{ $t('settings.abacus.step2') }}</p>
          <p class="font-mono text-lg tracking-widest">{{ status.userCode }}</p>
        </div>
        <div class="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 class="h-4 w-4 animate-spin" />
          {{ $t('settings.abacus.waiting') }}
        </div>
        <ShadcnButton type="button" variant="outline" class="border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground" :disabled="actionPending" @click="runAction('reset', 'settings.abacus.resetFailed')">
          {{ $t('settings.abacus.cancel') }}
        </ShadcnButton>
      </div>

      <div v-else-if="status.state === 'error'" class="space-y-3">
        <p role="alert" class="text-sm text-destructive">{{ status.errorMessage || $t('settings.abacus.genericError') }}</p>
        <ShadcnButton type="button" variant="outline" :disabled="actionPending" @click="runAction('reset', 'settings.abacus.resetFailed')">
          {{ $t('settings.abacus.retry') }}
        </ShadcnButton>
      </div>

      <div v-else-if="status.state !== 'unconfigured'" class="space-y-3">
        <template v-if="status.loggedIn">
          <p class="text-sm text-success">{{ $t('settings.abacus.connected') }}</p>
          <p v-if="status.account?.email || status.account?.name" class="text-sm text-muted-foreground">
            {{ $t('settings.abacus.accountLabel') }}
            <span class="font-medium">{{ status.account.email || status.account.name }}</span>
          </p>
          <p v-else class="text-sm text-muted-foreground">{{ $t('settings.abacus.accountUnknown') }}</p>
        </template>
        <p v-else class="text-sm">
          {{ $t('settings.abacus.statusLabel') }} <span class="font-medium">{{ $t('settings.abacus.notConnected') }}</span>
        </p>
        <div class="space-y-1">
          <ShadcnLabel>{{ $t('settings.abacus.emailLabel') }}</ShadcnLabel>
          <ShadcnInput v-model="email" type="email" autocomplete="email" :disabled="actionPending" />
        </div>
        <ShadcnButton type="button" :variant="status.loggedIn ? 'outline' : 'default'" :disabled="actionPending || !email.trim()" @click="runAction('login', 'settings.abacus.loginStartFailed')">
          {{ actionPending ? $t('settings.abacus.starting') : status.loggedIn ? $t('settings.abacus.reconnect') : $t('settings.abacus.startLogin') }}
        </ShadcnButton>
      </div>
    </template>

    <p v-if="abacusError" role="alert" class="text-sm text-destructive border-t pt-3">{{ abacusError }}</p>
  </div>
</template>
