<script setup lang="ts">
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
import { Button } from '@/components/ui/button'
import { answerConfirm, pendingConfirm } from '~/composables/useConfirm'

// Leaving the page withdraws the question, so nothing is deleted afterwards.
const route = useRoute()
watch(() => route.path, () => answerConfirm(false))
</script>

<template>
  <AlertDialogRoot :open="pendingConfirm != null" @update:open="(open) => !open && answerConfirm(false)">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-black/50" />
      <AlertDialogContent
        class="bg-background fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border p-6 shadow-lg"
      >
        <AlertDialogTitle class="text-sm font-semibold">{{ pendingConfirm?.labels?.title ?? $t('confirmDialog.title') }}</AlertDialogTitle>
        <AlertDialogDescription class="text-sm text-muted-foreground">{{ pendingConfirm?.message }}</AlertDialogDescription>
        <div class="flex justify-end gap-2">
          <AlertDialogCancel as-child>
            <Button type="button" variant="outline">{{ $t('confirmDialog.cancel') }}</Button>
          </AlertDialogCancel>
          <!-- Not AlertDialogAction: that closes the dialog on its own, which
               would answer "no" before this handler answers "yes". -->
          <Button type="button" :variant="pendingConfirm?.labels ? 'default' : 'destructive'" @click="answerConfirm(true)">{{ pendingConfirm?.labels?.confirm ?? $t('confirmDialog.confirm') }}</Button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
