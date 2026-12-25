<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { useEditForm } from '~/composables/settings/useEditForm'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useSettingsError } from '~/composables/settings/useSettingsError'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'
import {
  buildLlmProfilesBody, canSelectBatch, keepsStoredKey, LLM_PROVIDER_PRESETS, llmProfileToForm, newLlmProfileForm, supportsBatch, type LlmProfile,
} from '~/lib/llm-profile-form'

// `closed` also fires without saving: the sign-in may have changed meanwhile.
const emit = defineEmits<{ saved: []; deleted: []; closed: [] }>()

const { t } = useI18n()
const { normalizeSettingsError } = useSettingsError()
const { pending, error, run } = useSettingsAction()
const { llmBatchJobs } = useSettingsTaskOverview()

/** Null while a new profile is being created. */
const stored = ref<LlmProfile | null>(null)
const submitted = ref(false)
const { open, form, dirty, edit: openForm } = useEditForm(() => newLlmProfileForm())

const models = ref<{ id: string; label: string }[]>([])
const modelsPending = ref(false)
const modelsError = ref<string | null>(null)
const modelKeyRequired = ref(false)
let modelsRequestId = 0

const batchCapability = computed(() => llmBatchJobs.value?.capabilities?.[form.value.provider] ?? null)
const batchBroken = computed(() => batchCapability.value?.ok === false)
const keyStored = computed(() => stored.value?.apiKeySet === true && keepsStoredKey(stored.value, form.value))
const batchAllowed = computed(() => canSelectBatch(form.value, keyStored.value, batchBroken.value))
// The current model stays visible even when the provider's list lacks it or
// did not load; not while loading, as the select keeps the first label it saw.
const modelOptions = computed(() => {
  const { model } = form.value
  if (modelsPending.value || !model || models.value.some((option) => option.id === model)) return models.value
  return [{ id: model, label: model }, ...models.value]
})

// `manual`: OpenAI-compatible endpoints are arbitrary hosts, so their model
// list is only fetched on an explicit click, never on opening the panel.
async function loadModels(manual = false): Promise<void> {
  const requestId = ++modelsRequestId
  models.value = []
  modelsError.value = null
  modelKeyRequired.value = false
  modelsPending.value = false
  if (form.value.provider === 'openai-compatible' && !manual) return
  modelsPending.value = true
  try {
    const { id, provider, baseUrl, apiKey } = form.value
    const result = await $fetch<{ models: { id: string; label: string }[]; keyRequired?: boolean }>('/api/settings/llm-provider/models', {
      method: 'POST',
      body: { profileId: id, provider, baseUrl, apiKey: apiKey || undefined },
    })
    if (requestId !== modelsRequestId) return
    models.value = result.models
    modelKeyRequired.value = !!result.keyRequired
  } catch (err) {
    if (requestId === modelsRequestId) modelsError.value = normalizeSettingsError(err, t('settings.llmProvider.modelLoadError'))
  } finally {
    if (requestId === modelsRequestId) modelsPending.value = false
  }
}

function edit(profile: LlmProfile | null): void {
  stored.value = profile
  submitted.value = false
  error.value = null
  openForm(profile ? llmProfileToForm(profile) : newLlmProfileForm(t('settings.llmProvider.newProfileName')))
  void loadModels()
}

function onProviderChange(): void {
  Object.assign(form.value, LLM_PROVIDER_PRESETS[form.value.provider])
  if (!supportsBatch(form.value)) form.value.executionMode = 'sync'
  void loadModels()
}

async function save(): Promise<void> {
  submitted.value = true
  if (!form.value.model.trim()) return
  const saved = await run(async () => {
    // Read again right before writing: the route replaces the whole list.
    const { profiles } = await $fetch<{ profiles: LlmProfile[] }>('/api/settings/llm-profiles', { cache: 'no-store' })
    await $fetch('/api/settings/llm-profiles', { method: 'PUT', body: buildLlmProfilesBody(profiles, form.value, batchAllowed.value) })
    return true
  }, 'settings.llmProvider.saveError')
  if (!saved) return
  open.value = false
  emit('saved')
}

async function remove(profile: LlmProfile): Promise<void> {
  // Irreversible: the server drops the stored key and strips the profile from
  // every assignment chain.
  if (!await askConfirmation(t('settings.llmProvider.deleteConfirm', { name: profile.name }))) return
  const result = await run(() => $fetch<{ ok: true }>(`/api/settings/llm-profiles/${profile.id}`, { method: 'DELETE' }), 'settings.llmProvider.deleteError')
  if (result === undefined) return
  open.value = false
  emit('deleted')
}

watch(open, (value) => { if (!value) emit('closed') })
defineExpose({ edit })
</script>

<template>
  <SettingsEditPanel
    v-model:open="open"
    :title="stored ? $t('settings.llmProvider.editHeading') : $t('settings.llmProvider.createHeading')"
    :dirty="dirty"
    :pending="pending"
    :error="error"
    @submit="save"
  >
    <div class="space-y-1">
      <ShadcnLabel for="llm-profile-name">{{ $t('settings.llmProvider.profileNameLabel') }}</ShadcnLabel>
      <ShadcnInput id="llm-profile-name" v-model="form.name" />
    </div>
    <div class="space-y-1">
      <ShadcnLabel for="llm-profile-provider">{{ $t('settings.llmProvider.providerLabel') }}</ShadcnLabel>
      <ShadcnSelect v-model="form.provider" @update:model-value="onProviderChange">
        <ShadcnSelectTrigger id="llm-profile-provider" class="w-full"><ShadcnSelectValue /></ShadcnSelectTrigger>
        <ShadcnSelectContent>
          <ShadcnSelectItem v-for="(_, provider) in LLM_PROVIDER_PRESETS" :key="provider" :value="provider">{{ $t(`settings.llmProvider.providers.${provider}`) }}</ShadcnSelectItem>
        </ShadcnSelectContent>
      </ShadcnSelect>
    </div>
    <div class="space-y-1">
      <ShadcnLabel for="llm-profile-url">{{ $t('settings.llmProvider.baseUrlLabel') }}</ShadcnLabel>
      <ShadcnInput id="llm-profile-url" v-model="form.baseUrl" required />
      <p v-if="form.provider === 'openai-compatible'" class="text-xs text-muted-foreground">{{ $t('settings.llmProvider.openaiCompatibleHint') }}</p>
    </div>
    <div class="space-y-1">
      <ShadcnLabel for="llm-profile-key">{{ $t('settings.llmProvider.apiKeyLabel') }}</ShadcnLabel>
      <ShadcnInput
        id="llm-profile-key"
        v-model="form.apiKey"
        type="password"
        autocomplete="off"
        :placeholder="keyStored ? $t('settings.llmProvider.apiKeyPlaceholderSet') : $t('settings.llmProvider.apiKeyPlaceholderUnset')"
      />
      <ShadcnLabel v-if="keyStored" class="flex items-center gap-2 text-xs text-muted-foreground">
        <ShadcnCheckbox v-model="form.clearApiKey" />
        {{ $t('settings.llmProvider.apiKeyClearOnSave') }}
      </ShadcnLabel>
      <p v-else-if="stored?.apiKeySet && !form.apiKey" class="text-xs text-warning">{{ $t('settings.llmProvider.apiKeyNotKept') }}</p>
      <p v-if="stored?.apiKeyMissing && !form.apiKey.trim()" class="text-xs text-destructive">{{ $t('settings.llmProvider.apiKeyMissing') }}</p>
    </div>
    <div class="space-y-1">
      <ShadcnLabel for="llm-profile-model">{{ $t('settings.llmProvider.modelLabel') }}</ShadcnLabel>
      <div class="flex gap-2">
        <template v-if="form.provider === 'openai-compatible'">
          <ShadcnInput id="llm-profile-model" v-model="form.model" list="llm-profile-models" />
          <datalist id="llm-profile-models">
            <option v-for="option in models" :key="option.id" :value="option.id">{{ option.label }}</option>
          </datalist>
        </template>
        <ShadcnSelect v-else v-model="form.model" :disabled="modelsPending || !modelOptions.length">
          <ShadcnSelectTrigger id="llm-profile-model" class="min-w-0 flex-1">
            <ShadcnSelectValue :placeholder="modelsPending ? $t('settings.llmProvider.modelLoading') : $t('settings.llmProvider.modelSelectPlaceholder')" />
          </ShadcnSelectTrigger>
          <ShadcnSelectContent>
            <ShadcnSelectItem v-for="option in modelOptions" :key="option.id" :value="option.id">{{ option.label }}</ShadcnSelectItem>
          </ShadcnSelectContent>
        </ShadcnSelect>
        <ShadcnButton type="button" variant="outline" :disabled="modelsPending || !form.baseUrl.trim()" @click="loadModels(true)">
          {{ $t('settings.llmProvider.modelRefresh') }}
        </ShadcnButton>
      </div>
      <p v-if="submitted && !form.model.trim()" role="alert" class="text-xs text-destructive">{{ $t('settings.llmProvider.modelRequired') }}</p>
      <p v-if="modelKeyRequired" class="text-xs text-muted-foreground">{{ $t('settings.llmProvider.modelKeyRequired') }}</p>
      <p v-if="modelsError" role="alert" class="text-xs text-destructive">{{ modelsError }}</p>
    </div>
    <div class="space-y-1">
      <ShadcnLabel for="llm-profile-mode">{{ $t('settings.llmProvider.executionModeLabel') }}</ShadcnLabel>
      <ShadcnSelect v-model="form.executionMode">
        <ShadcnSelectTrigger id="llm-profile-mode" class="w-full"><ShadcnSelectValue /></ShadcnSelectTrigger>
        <ShadcnSelectContent>
          <ShadcnSelectItem value="sync">{{ $t('settings.llmProvider.executionModeSync') }}</ShadcnSelectItem>
          <ShadcnSelectItem v-if="supportsBatch(form)" value="batch" :disabled="!batchAllowed">{{ $t('settings.llmProvider.executionModeBatch') }}</ShadcnSelectItem>
        </ShadcnSelectContent>
      </ShadcnSelect>
      <p v-if="!supportsBatch(form)" class="text-xs text-muted-foreground">{{ $t('settings.llmProvider.batchUnsupported') }}</p>
      <p v-else-if="batchCapability?.source === 'config'" class="text-xs text-destructive">{{ $t('settings.llmProvider.batchConfigGated') }}</p>
      <p v-else-if="batchBroken" class="text-xs text-destructive">{{ $t('settings.llmProvider.batchBroken', { message: batchCapability?.message ?? '' }) }}</p>
      <p v-if="form.provider === 'openrouter' && form.executionMode === 'batch'" class="text-xs text-muted-foreground">{{ $t('settings.llmProvider.batchTextOnly') }}</p>
    </div>

    <template #extra>
      <SettingsClaudeFlow v-if="form.provider === 'claude-proxy'" />
      <SettingsAbacusFlow v-else-if="form.provider === 'abacus-proxy'" />
    </template>
    <template #delete>
      <ShadcnButton v-if="stored" type="button" variant="destructive" :disabled="pending" @click="remove(stored)">
        <Trash2 class="h-4 w-4" /> {{ $t('settings.editPanel.delete') }}
      </ShadcnButton>
    </template>
  </SettingsEditPanel>
</template>
