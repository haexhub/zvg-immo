<script setup lang="ts">
import { useAutomationSettings } from '~/composables/settings/useAutomationSettings'
import { useLlmStop } from '~/composables/settings/useLlmStop'

const { settings, pending, error, load, save } = useAutomationSettings()
const { stopped: llmStopped, pending: stopPending, error: stopError, saveError: stopSaveError, load: loadStop, setStopped } = useLlmStop()

const switches = [
  { key: 'crawlersEnabled', label: 'settings.automation.crawlersLabel', help: 'settings.automation.crawlersHelp' },
  { key: 'llmEnabled', label: 'settings.automation.llmLabel', help: 'settings.automation.llmHelp' },
] as const

function reload(): void {
  void load()
  void loadStop()
}

onMounted(reload)
</script>

<template>
  <section class="space-y-3">
    <div>
      <h2 class="text-lg font-semibold">{{ $t('settings.automation.title') }}</h2>
      <p class="text-sm text-muted-foreground">{{ $t('settings.automation.description') }}</p>
    </div>
    <div class="divide-y rounded-lg border">
      <div v-for="item in switches" :key="item.key" class="flex items-center justify-between gap-4 p-4">
        <ShadcnLabel :for="`automation-${item.key}`" class="flex flex-col items-start gap-1">
          {{ $t(item.label) }}
          <span class="text-sm font-normal text-muted-foreground">{{ $t(item.help) }}</span>
        </ShadcnLabel>
        <ShadcnSwitch
          :id="`automation-${item.key}`"
          :model-value="settings?.[item.key] ?? false"
          :disabled="!settings || pending"
          @update:model-value="(value: boolean) => save({ [item.key]: value })"
        />
      </div>
      <div class="flex flex-wrap items-center justify-between gap-4 p-4" :class="{ 'bg-destructive/10': llmStopped }">
        <div class="min-w-0 flex-1 basis-64 space-y-1">
          <p class="text-sm font-medium">{{ llmStopped ? $t('settings.llmKillSwitch.stoppedTitle') : $t('settings.llmKillSwitch.title') }}</p>
          <p class="text-sm text-muted-foreground">{{ $t('settings.llmKillSwitch.description') }}</p>
        </div>
        <ShadcnButton
          type="button"
          :variant="llmStopped ? 'outline' : 'destructive'"
          size="sm"
          :disabled="llmStopped === null || stopPending"
          @click="setStopped(!llmStopped)"
        >
          {{ llmStopped ? $t('settings.llmKillSwitch.release') : $t('settings.llmKillSwitch.stop') }}
        </ShadcnButton>
      </div>
    </div>
    <div v-if="error || stopError || stopSaveError" class="flex flex-wrap items-center gap-2">
      <p role="alert" class="text-sm text-destructive">{{ [error, stopError, stopSaveError].filter(Boolean).join(' ') }}</p>
      <ShadcnButton type="button" variant="outline" size="sm" :disabled="pending || stopPending" @click="reload">{{ $t('settings.automation.retry') }}</ShadcnButton>
    </div>
    <p class="text-xs text-muted-foreground">{{ $t('settings.automation.manualHint') }}</p>
  </section>
</template>
