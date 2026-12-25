<script setup lang="ts">
import { Pencil, Plus } from '@lucide/vue'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { AdminLawyer } from '~/server/api/settings/lawyers/index.get'

const { t, locale } = useI18n()
const { pending: listPending, error: listError, run: runList } = useSettingsAction()
const { pending: togglePending, error: toggleError, run: runToggle } = useSettingsAction()

const lawyers = ref<AdminLawyer[] | null>(null)
const message = ref<string | null>(null)
const panel = ref<{ edit: (lawyer: AdminLawyer | null) => void } | null>(null)

async function loadLawyers(): Promise<void> {
  const result = await runList(() => $fetch<AdminLawyer[]>('/api/settings/lawyers'), 'settings.lawyers.loadError')
  if (result) lawyers.value = result
}

function edit(lawyer: AdminLawyer | null): void {
  message.value = null
  panel.value?.edit(lawyer)
}

function onChanged(key: 'saved' | 'deleted'): void {
  message.value = t(`settings.editPanel.${key}`)
  void loadLawyers()
}

async function setActive(lawyer: AdminLawyer, active: boolean): Promise<void> {
  message.value = null
  const { name, firm, email, phone, countries, specialization, languages, website, commissionCents } = lawyer
  const result = await runToggle(() => $fetch<AdminLawyer>(`/api/settings/lawyers/${lawyer.id}`, {
    method: 'PUT',
    body: { name, firm, email, phone, countries, specialization, languages, website, commissionCents, active },
  }), 'settings.lawyers.updateError')
  if (result !== undefined) await loadLawyers()
}

function coreData(lawyer: AdminLawyer): string {
  const commission = lawyer.commissionCents != null
    ? t('settings.lawyers.commission', { amount: (lawyer.commissionCents / 100).toLocaleString(locale.value, { style: 'currency', currency: 'EUR' }) })
    : null
  return [lawyer.countries.join(', ').toUpperCase(), commission].filter(Boolean).join(' · ')
}

onMounted(loadLawyers)
</script>

<template>
  <ShadcnCard>
    <ShadcnCardHeader>
      <ShadcnCardTitle>{{ $t('settings.lawyers.title') }}</ShadcnCardTitle>
      <ShadcnCardAction>
        <ShadcnButton type="button" size="sm" @click="edit(null)"><Plus class="h-4 w-4" /> {{ $t('settings.lawyers.add') }}</ShadcnButton>
      </ShadcnCardAction>
    </ShadcnCardHeader>
    <ShadcnCardContent class="space-y-4">
      <p class="text-sm text-muted-foreground">{{ $t('settings.lawyers.description') }}</p>
      <p v-if="listError" role="alert" class="text-sm text-destructive">{{ listError }}</p>
      <p v-if="toggleError" role="alert" class="text-sm text-destructive">{{ toggleError }}</p>
      <p v-if="message" role="status" class="text-sm text-success">{{ message }}</p>

      <ul v-if="lawyers?.length" class="divide-y rounded-lg border">
        <li v-for="lawyer in lawyers" :key="lawyer.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
          <div class="min-w-0 flex-1 basis-48">
            <p class="break-words text-sm font-medium">{{ lawyer.name }}</p>
            <p v-if="lawyer.firm" class="break-words text-xs text-muted-foreground">{{ lawyer.firm }}</p>
          </div>
          <p class="min-w-0 flex-1 basis-40 text-sm text-muted-foreground tabular-nums">{{ coreData(lawyer) }}</p>
          <ShadcnLabel class="flex w-32 items-center gap-2 font-normal" :class="{ 'text-muted-foreground': !lawyer.active }">
            <ShadcnSwitch :model-value="lawyer.active" :disabled="togglePending || listPending" @update:model-value="(active: boolean) => setActive(lawyer, active)" />
            {{ lawyer.active ? $t('settings.lawyers.active') : $t('settings.lawyers.inactive') }}
          </ShadcnLabel>
          <ShadcnButton type="button" variant="outline" size="sm" :aria-label="$t('settings.editPanel.editNamed', { name: lawyer.name })" @click="edit(lawyer)">
            <Pencil class="h-4 w-4" /> {{ $t('settings.editPanel.edit') }}
          </ShadcnButton>
        </li>
      </ul>
      <p v-else-if="lawyers" class="text-sm text-muted-foreground">{{ $t('settings.lawyers.empty') }}</p>

      <SettingsLawyerPanel ref="panel" @saved="onChanged('saved')" @deleted="onChanged('deleted')" />
    </ShadcnCardContent>
  </ShadcnCard>
</template>
