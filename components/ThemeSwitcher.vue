<script setup lang="ts">
import type { ThemePreference } from '~/composables/useThemePreference'

const { theme, setPreferredTheme } = useThemePreference()
const options: ThemePreference[] = ['system', 'light', 'dark']
</script>

<template>
  <ShadcnSelect :model-value="theme" @update:model-value="setPreferredTheme($event as ThemePreference)">
    <ShadcnSelectTrigger class="w-auto gap-2 bg-card" :aria-label="$t('themeSwitcher.label')">
      <ShadcnSelectValue>{{ $t(`themeSwitcher.options.${theme}`) }}</ShadcnSelectValue>
    </ShadcnSelectTrigger>
    <ShadcnSelectContent>
      <ShadcnSelectItem v-for="o in options" :key="o" :value="o">{{ $t(`themeSwitcher.options.${o}`) }}</ShadcnSelectItem>
    </ShadcnSelectContent>
  </ShadcnSelect>
</template>
