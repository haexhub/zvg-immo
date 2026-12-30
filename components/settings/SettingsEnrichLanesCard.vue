<script setup lang="ts">
import { useAutomationSettings } from '~/composables/settings/useAutomationSettings'

const LANES_LIMIT = 4

const { settings, pending, error, load, save } = useAutomationSettings()
const saved = ref(false)
const submitted = ref(false)
// '' means "use the default".
const draft = ref('')

/** null = default, undefined = not a valid number. */
const lanes = computed(() => {
  const trimmed = String(draft.value).trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  return Number.isInteger(n) && n >= 1 && n <= LANES_LIMIT ? n : undefined
})
const changed = computed(() => !!settings.value && lanes.value !== settings.value.enrichLanes)

function applyLoaded(): void {
  draft.value = String(settings.value?.enrichLanes ?? '')
}

async function reload(): Promise<void> {
  await load()
  applyLoaded()
}

async function submit(): Promise<void> {
  saved.value = false
  submitted.value = true
  if (lanes.value === undefined) return
  saved.value = await save({ enrichLanes: lanes.value })
  if (!saved.value) return
  submitted.value = false
  applyLoaded()
}

onMounted(reload)
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.automation.lanesTitle') }}</ShadcnCardTitle>
    </ShadcnCardHeader>
    <ShadcnCardContent>
      <form class="space-y-4" novalidate @submit.prevent="submit">
        <div v-if="error" class="flex items-center gap-2">
          <p role="alert" class="text-sm text-destructive">{{ error }}</p>
          <ShadcnButton v-if="!settings" type="button" variant="outline" size="sm" :disabled="pending" @click="reload">{{ $t('settings.automation.retry') }}</ShadcnButton>
        </div>
        <div class="max-w-sm space-y-2">
          <ShadcnLabel for="enrich-lanes">{{ $t('settings.automation.lanesLabel') }}</ShadcnLabel>
          <ShadcnInput
            id="enrich-lanes" v-model="draft" type="number" min="1" :max="LANES_LIMIT" step="1"
            :placeholder="String(settings?.enrichLanesDefault ?? '')" :disabled="!settings || pending"
          />
          <p v-if="submitted && lanes === undefined" role="alert" class="text-xs text-destructive">{{ $t('settings.automation.rangeInvalid', { max: LANES_LIMIT }) }}</p>
          <p class="text-xs text-muted-foreground">{{ $t('settings.automation.lanesHelp', { default: settings?.enrichLanesDefault ?? '–' }) }}</p>
        </div>
        <div class="flex items-center gap-3">
          <ShadcnButton type="submit" size="sm" :disabled="!changed || pending">{{ $t('settings.automation.budgetSave') }}</ShadcnButton>
          <p v-if="saved" class="text-sm text-success">{{ $t('settings.llm.saved') }}</p>
        </div>
      </form>
    </ShadcnCardContent>
  </ShadcnCard>
</template>
