<script setup lang="ts">
import { activeSettingsNavKey, SETTINGS_NAV } from '~/lib/settings-nav'

const route = useRoute()
const activeKey = computed(() => activeSettingsNavKey(route.path))
</script>

<template>
  <nav :aria-label="$t('settings.heading')" class="space-y-5">
    <div v-for="group in SETTINGS_NAV" :key="group.group" class="space-y-1">
      <p class="px-3 text-xs font-semibold text-muted-foreground">{{ $t(`settings.nav.${group.group}`) }}</p>
      <Button
        v-for="item in group.items"
        :key="item.key"
        as-child
        variant="ghost"
        class="w-full justify-start"
        :class="activeKey === item.key ? 'bg-accent font-semibold' : 'font-normal'"
      >
        <NuxtLink :to="item.to" :aria-current="activeKey === item.key ? 'page' : undefined">{{ $t(`settings.nav.${item.key}`) }}</NuxtLink>
      </Button>
    </div>
  </nav>
</template>
