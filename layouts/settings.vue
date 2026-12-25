<script setup lang="ts">
// Admin area: session gate, navigation and run indicator around every page
// under /settings. Without a session the page itself is not rendered, so no
// card sends a request before the login and the requested address is kept.
// The actual protection is server/middleware/settings-auth.ts.
import { ArrowLeft, Loader2, Menu } from '@lucide/vue'
import { settingsSessionExpiredKey, useSettingsError } from '~/composables/settings/useSettingsError'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import { activeSettingsNavKey } from '~/lib/settings-nav'

const { t } = useI18n()
const route = useRoute()

const session = ref<'unknown' | 'none' | 'active'>('unknown')
const password = ref('')
const loginError = ref<string | null>(null)
const loginPending = ref(false)
const logoutError = ref<string | null>(null)
const menuOpen = ref(false)

useHead({ title: () => t('settings.pageTitle', { area: t(`settings.nav.${activeSettingsNavKey(route.path)}`) }) })
useSeoMeta({ robots: 'noindex, nofollow' })

function endSession(): void {
  session.value = 'none'
  stopProgressPolling()
}

provide(settingsSessionExpiredKey, endSession)

const { normalizeSettingsError } = useSettingsError(endSession)
const { stopProgressPolling } = useSettingsTaskOverview()
// The progress timer is module-scoped and shared by all cards; leaving
// /settings must not keep it polling the expensive overview endpoint.
onBeforeUnmount(stopProgressPolling)

watch(() => route.fullPath, () => { menuOpen.value = false })

async function probeSession(): Promise<void> {
  try {
    const res = await $fetch<{ authed: boolean }>('/api/settings/session', { cache: 'no-store' })
    session.value = res.authed ? 'active' : 'none'
  } catch {
    session.value = 'none'
  }
}

async function login(): Promise<void> {
  loginError.value = null
  loginPending.value = true
  try {
    await $fetch('/api/settings/login', { method: 'POST', body: { password: password.value } })
    password.value = ''
    session.value = 'active'
  } catch (err) {
    const e = typeof err === 'object' && err !== null
      ? err as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
      : {}
    loginError.value = e.data?.statusMessage || e.statusMessage || e.message || t('settings.login.error')
  } finally {
    loginPending.value = false
  }
}

async function logout(): Promise<void> {
  logoutError.value = null
  try {
    await $fetch('/api/settings/logout', { method: 'POST' })
    endSession()
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 401) endSession()
    else logoutError.value = normalizeSettingsError(err, t('settings.logoutAdminError'))
  }
}

onMounted(probeSession)
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <SiteHeader />

    <div v-if="session === 'unknown'" class="flex flex-1 items-center justify-center py-16">
      <Loader2 class="h-6 w-6 animate-spin text-muted-foreground" />
    </div>

    <main v-else-if="session === 'none'" class="flex-1 space-y-6 px-4 py-6">
      <h1 class="text-center text-2xl font-bold">{{ $t('settings.heading') }}</h1>
      <AdminAuctionTechnicalLoginCard v-model:password="password" :pending="loginPending" :error="loginError" @submit="login" />
    </main>

    <div v-else class="flex flex-1">
      <aside class="hidden w-56 shrink-0 border-r bg-muted/30 md:block">
        <div class="sticky top-16 space-y-5 px-3 py-6">
          <SettingsNav />
          <ShadcnButton as-child variant="ghost" class="w-full justify-start font-normal text-muted-foreground">
            <NuxtLink to="/search"><ArrowLeft class="h-4 w-4" /> {{ $t('settings.back') }}</NuxtLink>
          </ShadcnButton>
        </div>
      </aside>

      <div class="min-w-0 flex-1 px-4 py-4 md:px-8">
        <div class="mx-auto max-w-6xl space-y-6">
          <div class="flex flex-wrap items-center gap-2">
            <ShadcnSheet v-model:open="menuOpen">
              <ShadcnSheetTrigger as-child>
                <ShadcnButton type="button" variant="outline" size="sm" class="md:hidden">
                  <Menu class="h-4 w-4" /> {{ $t('settings.menu') }}
                </ShadcnButton>
              </ShadcnSheetTrigger>
              <ShadcnSheetContent :close-label="$t('common.close')" side="left" class="w-72 overflow-y-auto">
                <ShadcnSheetHeader>
                  <ShadcnSheetTitle>{{ $t('settings.heading') }}</ShadcnSheetTitle>
                  <ShadcnSheetDescription class="sr-only">{{ $t('settings.menuDescription') }}</ShadcnSheetDescription>
                </ShadcnSheetHeader>
                <div class="space-y-5 px-3 pb-6">
                  <SettingsNav />
                  <ShadcnButton as-child variant="ghost" class="w-full justify-start font-normal text-muted-foreground">
                    <NuxtLink to="/search"><ArrowLeft class="h-4 w-4" /> {{ $t('settings.back') }}</NuxtLink>
                  </ShadcnButton>
                </div>
              </ShadcnSheetContent>
            </ShadcnSheet>
            <div class="ml-auto flex items-center gap-2">
              <SettingsRunIndicator />
              <ShadcnButton type="button" variant="ghost" size="sm" @click="logout">{{ $t('settings.logoutAdmin') }}</ShadcnButton>
            </div>
            <p v-if="logoutError" role="alert" class="w-full text-right text-sm text-destructive">{{ logoutError }}</p>
          </div>
          <main class="space-y-6 pb-10">
            <slot />
          </main>
        </div>
      </div>
    </div>
  </div>
</template>
