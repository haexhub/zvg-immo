<script setup lang="ts">
import { useAutomationSettings } from '~/composables/settings/useAutomationSettings'

const MAX_PER_RUN_LIMIT = 1000
const CONCURRENCY_LIMIT = 24

const { settings, pending, error, load, save } = useAutomationSettings()
const saved = ref(false)
// Drafts of the two number inputs; '' means "use the default".
const maxPerRunDraft = ref('')
const concurrencyDraft = ref('')

/** null = default, undefined = not a valid number. */
function parseDraft(text: string | number, max: number): number | null | undefined {
  const trimmed = String(text).trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  return Number.isInteger(n) && n >= 1 && n <= max ? n : undefined
}
const maxPerRun = computed(() => parseDraft(maxPerRunDraft.value, MAX_PER_RUN_LIMIT))
const concurrency = computed(() => parseDraft(concurrencyDraft.value, CONCURRENCY_LIMIT))
const changed = computed(() => !!settings.value
  && (maxPerRun.value !== settings.value.llmMaxPerRun || concurrency.value !== settings.value.llmConcurrency))
const submitted = ref(false)

function applyLoaded(): void {
  maxPerRunDraft.value = String(settings.value?.llmMaxPerRun ?? '')
  concurrencyDraft.value = String(settings.value?.llmConcurrency ?? '')
}

async function reload(): Promise<void> {
  await load()
  applyLoaded()
}

async function submit(): Promise<void> {
  saved.value = false
  submitted.value = true
  if (maxPerRun.value === undefined || concurrency.value === undefined) return
  saved.value = await save({ llmMaxPerRun: maxPerRun.value, llmConcurrency: concurrency.value })
  if (!saved.value) return
  submitted.value = false
  applyLoaded()
}

onMounted(reload)
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.automation.limitsTitle') }}</ShadcnCardTitle>
    </ShadcnCardHeader>
    <ShadcnCardContent>
      <form class="space-y-4" novalidate @submit.prevent="submit">
        <div v-if="error" class="flex items-center gap-2">
          <p role="alert" class="text-sm text-destructive">{{ error }}</p>
          <ShadcnButton v-if="!settings" type="button" variant="outline" size="sm" :disabled="pending" @click="reload">{{ $t('settings.automation.retry') }}</ShadcnButton>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2">
            <ShadcnLabel for="llm-max-per-run">{{ $t('settings.automation.maxPerRunLabel') }}</ShadcnLabel>
            <ShadcnInput
              id="llm-max-per-run" v-model="maxPerRunDraft" type="number" min="1" :max="MAX_PER_RUN_LIMIT" step="1"
              :placeholder="String(settings?.llmMaxPerRunDefault ?? '')" :disabled="!settings || pending"
            />
            <p v-if="submitted && maxPerRun === undefined" role="alert" class="text-xs text-destructive">{{ $t('settings.automation.rangeInvalid', { max: MAX_PER_RUN_LIMIT }) }}</p>
            <p class="text-xs text-muted-foreground">{{ $t('settings.automation.maxPerRunHelp', { default: settings?.llmMaxPerRunDefault ?? '–' }) }}</p>
          </div>
          <div class="space-y-2">
            <ShadcnLabel for="llm-concurrency">{{ $t('settings.automation.concurrencyLabel') }}</ShadcnLabel>
            <ShadcnInput
              id="llm-concurrency" v-model="concurrencyDraft" type="number" min="1" :max="CONCURRENCY_LIMIT" step="1"
              :placeholder="String(settings?.llmConcurrencyDefault ?? '')" :disabled="!settings || pending"
            />
            <p v-if="submitted && concurrency === undefined" role="alert" class="text-xs text-destructive">{{ $t('settings.automation.rangeInvalid', { max: CONCURRENCY_LIMIT }) }}</p>
            <p class="text-xs text-muted-foreground">{{ $t('settings.automation.concurrencyHelp', { default: settings?.llmConcurrencyDefault ?? '–' }) }}</p>
          </div>
        </div>
        <div class="flex items-center gap-3">
          <ShadcnButton type="submit" size="sm" :disabled="!changed || pending">{{ $t('settings.automation.budgetSave') }}</ShadcnButton>
          <p v-if="saved" class="text-sm text-success">{{ $t('settings.llm.saved') }}</p>
        </div>
      </form>
    </ShadcnCardContent>
  </ShadcnCard>
</template>
