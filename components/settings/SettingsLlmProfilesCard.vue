<script setup lang="ts">
import { Pencil, Plus } from '@lucide/vue'
import { useLlmProfileOptions } from '~/composables/settings/useLlmProfileOptions'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { llmProfileState, type LlmProfile, type LlmProfileState } from '~/lib/llm-profile-form'
import type { AbacusSetupStatus } from '~/server/api/settings/abacus/status.get'
import type { ClaudeSetupStatus } from '~/server/api/settings/claude/status.get'

const { t } = useI18n()
const { error, run } = useSettingsAction()
const { setLlmProfileOptions } = useLlmProfileOptions()

const profiles = ref<LlmProfile[] | null>(null)
const signedIn = ref<{ 'claude-proxy': boolean | null; 'abacus-proxy': boolean | null }>({ 'claude-proxy': null, 'abacus-proxy': null })
const message = ref<string | null>(null)
const panel = ref<{ edit: (profile: LlmProfile | null) => void } | null>(null)

const STATE_CLASS: Record<LlmProfileState, string> = {
  keyMissing: 'text-destructive border-destructive/40',
  signedOut: 'text-destructive border-destructive/40',
  signedIn: 'text-success border-success/40',
  keySet: 'text-success border-success/40',
  signInUnknown: 'text-muted-foreground',
  noKey: 'text-muted-foreground',
}

/** Only for the badge; the panel reports why a sign-in cannot be checked. */
async function loadSignIn(): Promise<void> {
  const uses = (provider: string) => profiles.value?.some((profile) => profile.provider === provider)
  const [claude, abacus] = await Promise.all([
    uses('claude-proxy') ? $fetch<ClaudeSetupStatus>('/api/settings/claude/status').then((status) => !!status.credentialsExist).catch(() => null) : null,
    uses('abacus-proxy') ? $fetch<AbacusSetupStatus>('/api/settings/abacus/status').then((status) => status.loggedIn).catch(() => null) : null,
  ])
  signedIn.value = { 'claude-proxy': claude, 'abacus-proxy': abacus }
}

async function load(): Promise<void> {
  const result = await run(() => $fetch<{ profiles: LlmProfile[] }>('/api/settings/llm-profiles', { cache: 'no-store' }), 'settings.llmProvider.loadError')
  if (!result) return
  profiles.value = result.profiles
  setLlmProfileOptions(result.profiles)
  await loadSignIn()
}

function edit(profile: LlmProfile | null): void {
  message.value = null
  panel.value?.edit(profile)
}

function coreData(profile: LlmProfile): string {
  return [
    t(`settings.llmProvider.providers.${profile.provider}`),
    profile.model,
    profile.executionMode === 'batch' ? t('settings.llmProvider.executionModeBatch') : null,
  ].filter(Boolean).join(' · ')
}

onMounted(load)
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.llmProvider.title') }}</ShadcnCardTitle>
      <ShadcnCardAction>
        <ShadcnButton type="button" size="sm" @click="edit(null)"><Plus class="h-4 w-4" /> {{ $t('settings.llmProvider.addProfile') }}</ShadcnButton>
      </ShadcnCardAction>
    </ShadcnCardHeader>
    <ShadcnCardContent class="space-y-4">
      <p class="text-sm text-muted-foreground">{{ $t('settings.llmProvider.description') }}</p>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <p v-if="message" role="status" class="text-sm text-success">{{ message }}</p>

      <ul v-if="profiles?.length" class="divide-y rounded-lg border">
        <li v-for="profile in profiles" :key="profile.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
          <div class="min-w-0 flex-1 basis-56">
            <p class="break-words text-sm font-medium">{{ profile.name }}</p>
            <p class="break-words text-xs text-muted-foreground">{{ coreData(profile) }}</p>
          </div>
          <ShadcnBadge variant="outline" :class="STATE_CLASS[llmProfileState(profile, signedIn)]">{{ $t(`settings.llmProvider.states.${llmProfileState(profile, signedIn)}`) }}</ShadcnBadge>
          <ShadcnButton type="button" variant="outline" size="sm" :aria-label="$t('settings.editPanel.editNamed', { name: profile.name })" @click="edit(profile)">
            <Pencil class="h-4 w-4" /> {{ $t('settings.editPanel.edit') }}
          </ShadcnButton>
        </li>
      </ul>
      <p v-else-if="profiles" class="text-sm text-muted-foreground">{{ $t('settings.llmProvider.profilesEmpty') }}</p>

      <SettingsLlmProfilePanel
        ref="panel"
        @saved="message = $t('settings.editPanel.saved')"
        @deleted="message = $t('settings.editPanel.deleted')"
        @closed="load"
      />
    </ShadcnCardContent>
  </ShadcnCard>
</template>
