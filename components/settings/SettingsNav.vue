<script setup lang="ts">
import type { Component } from 'vue'
import {
  Archive, Bot, ChartLine, Coins, Earth, History, LayoutDashboard, Mail, MapPinned, Scale, Search, Server,
} from '@lucide/vue'
import { activeSettingsNavKey, SETTINGS_NAV } from '~/lib/settings-nav'

type NavKey = (typeof SETTINGS_NAV)[number]['items'][number]['key']
const ICONS: Record<NavKey, Component> = {
  overview: LayoutDashboard,
  dashboard: ChartLine,
  countries: Earth,
  runs: History,
  ai: Bot,
  aiCosts: Coins,
  locationData: MapPinned,
  search: Search,
  lawyers: Scale,
  messages: Mail,
  archive: Archive,
  system: Server,
}

const route = useRoute()
const activeKey = computed(() => activeSettingsNavKey(route.path))
</script>

<template>
  <nav :aria-label="$t('settings.heading')" class="space-y-5">
    <div v-for="group in SETTINGS_NAV" :key="group.group" class="space-y-1">
      <p class="px-3 text-xs font-semibold text-muted-foreground">{{ $t(`settings.nav.${group.group}`) }}</p>
      <ShadcnButton
        v-for="item in group.items"
        :key="item.key"
        as-child
        variant="ghost"
        class="w-full justify-start"
        :class="activeKey === item.key ? 'bg-hover font-semibold' : 'font-normal'"
      >
        <NuxtLink :to="item.to" :aria-current="activeKey === item.key ? 'page' : undefined">
          <component :is="ICONS[item.key]" class="h-4 w-4" aria-hidden="true" /> {{ $t(`settings.nav.${item.key}`) }}
        </NuxtLink>
      </ShadcnButton>
    </div>
  </nav>
</template>
