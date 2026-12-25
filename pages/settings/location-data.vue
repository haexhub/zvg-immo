<script setup lang="ts">
definePageMeta({ layout: 'settings' })
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-bold">{{ $t('settings.nav.locationData') }}</h1>
    <SettingsExternalDataCard />
    <SettingsGeoMetricsCard />
  </div>
</template>
