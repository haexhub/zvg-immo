<script setup lang="ts">
// @nuxtjs/i18n augments the Composer with `locales` at runtime (see its
// runtime/types.d.ts ComposerCustomProperties) but doesn't merge that type
// into vue-i18n's own Composer interface, so useI18n()'s return type is
// missing it here.
const { locale, locales } = useI18n() as unknown as ReturnType<typeof useI18n> & {
  locales: Ref<Array<string | { code: string; name?: string }>>
}
const { setPreferredLocale } = useLocalePreference()

const options = computed(() => locales.value.map(l => (
  typeof l === 'string' ? { code: l, name: l } : { code: l.code, name: l.name ?? l.code }
)))
const currentName = computed(() => options.value.find(o => o.code === locale.value)?.name ?? locale.value)
</script>

<template>
  <ShadcnSelect :model-value="locale" @update:model-value="setPreferredLocale($event as 'de' | 'en')">
    <ShadcnSelectTrigger class="w-auto gap-2 bg-card" :aria-label="$t('localeSwitcher.label')">
      <ShadcnSelectValue>{{ currentName }}</ShadcnSelectValue>
    </ShadcnSelectTrigger>
    <ShadcnSelectContent>
      <ShadcnSelectItem v-for="o in options" :key="o.code" :value="o.code">{{ o.name }}</ShadcnSelectItem>
    </ShadcnSelectContent>
  </ShadcnSelect>
</template>
