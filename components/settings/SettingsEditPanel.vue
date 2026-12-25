<script setup lang="ts">
// Side panel for editing one entry of a list. Closing it asks first when
// entries would be lost, and is not possible while they are being saved.
const props = defineProps<{
  title: string
  description?: string
  dirty: boolean
  pending: boolean
  error: string | null
}>()
const emit = defineEmits<{ submit: [] }>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const formId = useId()

async function close(): Promise<boolean> {
  if (!open.value) return true
  if (props.pending) return false
  if (props.dirty && !await askConfirmation(t('settings.editPanel.discardText'), {
    title: t('settings.editPanel.discardTitle'),
    confirm: t('settings.editPanel.discard'),
  })) return false
  open.value = false
  return true
}

onBeforeRouteLeave(close)
onBeforeRouteUpdate(close)
</script>

<template>
  <Sheet :open="open" @update:open="(value) => { if (!value) void close() }">
    <SheetContent class="w-full gap-0 sm:max-w-lg">
      <SheetHeader class="border-b pr-12">
        <SheetTitle>{{ title }}</SheetTitle>
        <SheetDescription :class="{ 'sr-only': !description }">{{ description || title }}</SheetDescription>
      </SheetHeader>
      <div class="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        <form :id="formId" class="space-y-4" @submit.prevent="emit('submit')">
          <slot />
        </form>
        <!-- Own actions of the entry: outside the form, so Enter there does not save. -->
        <slot name="extra" />
      </div>
      <SheetFooter class="border-t">
        <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <Button type="submit" :form="formId" :disabled="pending">{{ pending ? $t('settings.editPanel.saving') : $t('settings.editPanel.save') }}</Button>
          <Button type="button" variant="outline" :disabled="pending" @click="close">{{ $t('settings.editPanel.cancel') }}</Button>
          <div class="ml-auto"><slot name="delete" /></div>
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>
</template>
