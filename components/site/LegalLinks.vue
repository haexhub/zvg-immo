<script setup lang="ts">
const { enabled } = useLegalNotice()
</script>

<template>
  <nav v-if="enabled" class="flex gap-4 text-sm text-muted-foreground">
    <NuxtLink to="/impressum" class="hover:underline">{{ $t('legal.imprint') }}</NuxtLink>
    <NuxtLink to="/datenschutz" class="hover:underline">{{ $t('legal.privacy') }}</NuxtLink>
  </nav>
</template>
