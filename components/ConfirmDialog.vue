<script setup lang="ts">
import { answerConfirm, pendingConfirm } from '~/composables/useConfirm'

// Leaving the page withdraws the question, so nothing is deleted afterwards.
const route = useRoute()
watch(() => route.path, () => answerConfirm(false))
</script>

<template>
  <!-- Mounted per question: the portal is then appended after an open edit panel
       and lies above it, which has the same z-index. -->
  <ShadcnAlertDialog v-if="pendingConfirm" :open="true" @update:open="(open: boolean) => !open && answerConfirm(false)">
    <ShadcnAlertDialogContent class="w-[calc(100%-2rem)] max-w-md rounded-lg">
      <ShadcnAlertDialogTitle class="text-sm">{{ pendingConfirm.labels?.title ?? $t('confirmDialog.title') }}</ShadcnAlertDialogTitle>
      <ShadcnAlertDialogDescription>{{ pendingConfirm.message }}</ShadcnAlertDialogDescription>
      <ShadcnAlertDialogFooter>
        <ShadcnAlertDialogCancel as-child>
          <ShadcnButton type="button" variant="outline">{{ $t('confirmDialog.cancel') }}</ShadcnButton>
        </ShadcnAlertDialogCancel>
        <!-- Not ShadcnAlertDialogAction: that closes the dialog on its own, which
             would answer "no" before this handler answers "yes". -->
        <ShadcnButton type="button" :variant="pendingConfirm.labels ? 'default' : 'destructive'" @click="answerConfirm(true)">{{ pendingConfirm.labels?.confirm ?? $t('confirmDialog.confirm') }}</ShadcnButton>
      </ShadcnAlertDialogFooter>
    </ShadcnAlertDialogContent>
  </ShadcnAlertDialog>
</template>
