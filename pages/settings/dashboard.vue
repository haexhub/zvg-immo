<script setup lang="ts">
definePageMeta({ layout: 'settings' })
</script>

<template>
  <div class="space-y-8">
    <h1 class="text-2xl font-bold">{{ $t('settings.nav.dashboard') }}</h1>
    <SettingsDashboardServer />
    <SettingsDashboardProcessing />
  </div>
</template>
