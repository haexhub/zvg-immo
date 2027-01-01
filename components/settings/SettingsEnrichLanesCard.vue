<script setup lang="ts">
import { useAutomationSettings } from '~/composables/settings/useAutomationSettings'

const ENRICH_LIMIT = 4
const REPROCESS_LIMIT = 40

const { settings, pending, error, load, save } = useAutomationSettings()
const saved = ref(false)
const submitted = ref(false)
// '' means "use the default".
const enrichDraft = ref('')
const reprocessDraft = ref('')

/** null = default, undefined = not a valid number. */
function parseDraft(text: string | number, max: number): number | null | undefined {
  const trimmed = String(text).trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  return Number.isInteger(n) && n >= 1 && n <= max ? n : undefined
}
const enrichLanes = computed(() => parseDraft(enrichDraft.value, ENRICH_LIMIT))
const reprocessLanes = computed(() => parseDraft(reprocessDraft.value, REPROCESS_LIMIT))
const changed = computed(() => !!settings.value
  && (enrichLanes.value !== settings.value.enrichLanes || reprocessLanes.value !== settings.value.reprocessLanes))

function applyLoaded(): void {
  enrichDraft.value = String(settings.value?.enrichLanes ?? '')
  reprocessDraft.value = String(settings.value?.reprocessLanes ?? '')
}

async function reload(): Promise<void> {
  await load()
  applyLoaded()
}

async function submit(): Promise<void> {
  saved.value = false
  submitted.value = true
  if (enrichLanes.value === undefined || reprocessLanes.value === undefined) return
  saved.value = await save({ enrichLanes: enrichLanes.value, reprocessLanes: reprocessLanes.value })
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
            id="enrich-lanes" v-model="enrichDraft" type="number" min="1" :max="ENRICH_LIMIT" step="1"
            :placeholder="String(settings?.enrichLanesDefault ?? '')" :disabled="!settings || pending"
          />
          <p v-if="submitted && enrichLanes === undefined" role="alert" class="text-xs text-destructive">{{ $t('settings.automation.rangeInvalid', { max: ENRICH_LIMIT }) }}</p>
          <p class="text-xs text-muted-foreground">{{ $t('settings.automation.lanesHelp', { default: settings?.enrichLanesDefault ?? '–' }) }}</p>
        </div>
        <div class="max-w-sm space-y-2">
          <ShadcnLabel for="reprocess-lanes">{{ $t('settings.automation.reprocessLanesLabel') }}</ShadcnLabel>
          <ShadcnInput
            id="reprocess-lanes" v-model="reprocessDraft" type="number" min="1" :max="REPROCESS_LIMIT" step="1"
            :placeholder="String(settings?.reprocessLanesDefault ?? '')" :disabled="!settings || pending"
          />
          <p v-if="submitted && reprocessLanes === undefined" role="alert" class="text-xs text-destructive">{{ $t('settings.automation.rangeInvalid', { max: REPROCESS_LIMIT }) }}</p>
          <p class="text-xs text-muted-foreground">{{ $t('settings.automation.reprocessLanesHelp', { default: settings?.reprocessLanesDefault ?? '–' }) }}</p>
        </div>
        <div class="flex items-center gap-3">
          <ShadcnButton type="submit" size="sm" :disabled="!changed || pending">{{ $t('settings.automation.budgetSave') }}</ShadcnButton>
          <p v-if="saved" class="text-sm text-success">{{ $t('settings.llm.saved') }}</p>
        </div>
      </form>
    </ShadcnCardContent>
  </ShadcnCard>
</template>
