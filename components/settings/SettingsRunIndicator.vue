<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { useSettingsTaskOverview } from '~/composables/settings/useSettingsTaskOverview'

const { runningTaskCount, loadLlmBatchJobs } = useSettingsTaskOverview()

onMounted(loadLlmBatchJobs)
</script>

<template>
  <Button as-child variant="outline" size="sm">
    <NuxtLink to="/settings/runs">
      <Loader2 v-if="runningTaskCount > 0" class="h-4 w-4 animate-spin" />
      {{ runningTaskCount > 0 ? $t('settings.runs.active', { count: runningTaskCount }, runningTaskCount) : $t('settings.runs.idle') }}
    </NuxtLink>
  </Button>
</template>
