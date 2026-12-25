<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { useEditForm } from '~/composables/settings/useEditForm'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { AdminLawyer } from '~/server/api/settings/lawyers/index.get'

const emit = defineEmits<{ saved: []; deleted: [] }>()

const { t } = useI18n()
const { pending, error, run } = useSettingsAction()
const lawyer = ref<AdminLawyer | null>(null)

function toForm(l: AdminLawyer | null) {
  return {
    name: l?.name ?? '',
    firm: l?.firm ?? '',
    email: l?.email ?? '',
    phone: l?.phone ?? '',
    countries: (l?.countries ?? []).join(', '),
    specialization: l?.specialization ?? '',
    languages: (l?.languages ?? []).join(', '),
    website: l?.website ?? '',
    commissionEur: l?.commissionCents != null ? (l.commissionCents / 100).toFixed(2) : '',
    active: l?.active ?? true,
  }
}

const { open, form, dirty, edit: openForm } = useEditForm(() => toForm(null))

function edit(value: AdminLawyer | null): void {
  lawyer.value = value
  error.value = null
  openForm(toForm(value))
}

const FIELDS = [
  { key: 'name', required: true },
  { key: 'firm' },
  { key: 'email', type: 'email', required: true },
  { key: 'phone' },
  { key: 'countries', required: true, hint: true },
  { key: 'specialization' },
  { key: 'languages', hint: true },
  { key: 'website' },
  { key: 'commissionEur', type: 'number', min: '0', step: '0.01' },
] as const satisfies readonly { key: Exclude<keyof ReturnType<typeof toForm>, 'active'>; type?: string; required?: boolean; hint?: boolean; min?: string; step?: string }[]

function splitList(value: string): string[] {
  return value.split(',').map((part) => part.trim()).filter(Boolean)
}

async function save(): Promise<void> {
  const { name, firm, email, phone, countries, specialization, languages, website, active } = form.value
  const commissionEur = String(form.value.commissionEur).trim()
  const body = {
    name: name.trim(),
    firm: firm.trim() || null,
    email: email.trim(),
    phone: phone.trim() || null,
    countries: splitList(countries),
    specialization: specialization.trim() || null,
    languages: splitList(languages),
    website: website.trim() || null,
    commissionCents: commissionEur ? Math.round(parseFloat(commissionEur) * 100) : null,
    active,
  }
  const id = lawyer.value?.id
  const result = await run(() => (id
    ? $fetch<AdminLawyer>(`/api/settings/lawyers/${id}`, { method: 'PUT', body })
    : $fetch<AdminLawyer>('/api/settings/lawyers', { method: 'POST', body })), 'settings.lawyers.saveError')
  if (result === undefined) return
  open.value = false
  emit('saved')
}

async function remove(l: AdminLawyer): Promise<void> {
  if (!await askConfirmation(t('settings.lawyers.deleteConfirm', { name: l.name }))) return
  // The server answers with a specific message when the lawyer still has inquiries.
  const result = await run(() => $fetch<{ ok: true }>(`/api/settings/lawyers/${l.id}`, { method: 'DELETE' }), 'settings.lawyers.deleteError')
  if (result === undefined) return
  open.value = false
  emit('deleted')
}

defineExpose({ edit })
</script>

<template>
  <SettingsEditPanel
    v-model:open="open"
    :title="lawyer ? $t('settings.lawyers.editHeading') : $t('settings.lawyers.createHeading')"
    :dirty="dirty"
    :pending="pending"
    :error="error"
    @submit="save"
  >
    <div v-for="field in FIELDS" :key="field.key" class="space-y-1">
      <ShadcnLabel :for="`lawyer-${field.key}`">{{ $t(`settings.lawyers.fields.${field.key}`) }}{{ 'required' in field ? ' *' : '' }}</ShadcnLabel>
      <ShadcnInput
        :id="`lawyer-${field.key}`"
        v-model="form[field.key]"
        :type="'type' in field ? field.type : 'text'"
        :required="'required' in field"
        :min="'min' in field ? field.min : undefined"
        :step="'step' in field ? field.step : undefined"
      />
      <p v-if="'hint' in field" class="text-xs text-muted-foreground">{{ $t(`settings.lawyers.hints.${field.key}`) }}</p>
    </div>
    <ShadcnLabel class="flex items-center gap-2">
      <ShadcnCheckbox v-model="form.active" /> {{ $t('settings.lawyers.activeLabel') }}
    </ShadcnLabel>
    <template #delete>
      <ShadcnButton v-if="lawyer" type="button" variant="destructive" :disabled="pending" :title="$t('settings.lawyers.delete')" @click="remove(lawyer)">
        <Trash2 class="h-4 w-4" /> {{ $t('settings.editPanel.delete') }}
      </ShadcnButton>
    </template>
  </SettingsEditPanel>
</template>
