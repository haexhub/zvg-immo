<script setup lang="ts">
const { legal, enabled } = useLegalNotice()
if (!enabled) throw createError({ statusCode: 404, statusMessage: 'Not Found', fatal: true })

const { t } = useI18n()
useHead({ title: () => t('legal.imprint') })
</script>

<template>
  <main class="mx-auto max-w-2xl space-y-6 px-6 py-10">
    <h1 class="text-2xl font-bold tracking-tight">{{ $t('legal.imprint') }}</h1>
    <address class="not-italic">
      {{ legal.name }}<br>
      {{ legal.street }}<br>
      {{ legal.city }}
    </address>
    <p>
      <a :href="`mailto:${legal.email}`" class="text-primary hover:underline">{{ legal.email }}</a>
      <template v-if="legal.phone"><br>{{ legal.phone }}</template>
    </p>
  </main>
</template>
