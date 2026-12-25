<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'

const route = useRoute()
const { runningTaskCount, loadLlmBatchJobs } = useSettingsTaskOverview()

// The indicator outlives page changes, and scheduled runs start on their own.
watch(() => route.path, () => loadLlmBatchJobs())
onMounted(loadLlmBatchJobs)
</script>

<template>
  <ShadcnButton as-child variant="outline" size="sm">
    <NuxtLink to="/settings/runs">
      <Loader2 v-if="runningTaskCount > 0" class="h-4 w-4 animate-spin" />
      {{ runningTaskCount > 0 ? $t('settings.runs.active', { count: runningTaskCount }, runningTaskCount) : $t('settings.runs.idle') }}
    </NuxtLink>
  </ShadcnButton>
</template>
