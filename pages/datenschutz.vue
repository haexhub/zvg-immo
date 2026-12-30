<script setup lang="ts">
import { PRIVACY_TEXT } from '~/lib/privacy-text'

const { legal, enabled } = useLegalNotice()
if (!enabled) throw createError({ statusCode: 404, statusMessage: 'Not Found', fatal: true })

const { t, locale } = useI18n()
useHead({ title: () => t('legal.privacy') })
const sections = computed(() => PRIVACY_TEXT[locale.value === 'de' ? 'de' : 'en'])
</script>

<template>
  <main class="mx-auto max-w-2xl space-y-6 px-6 py-10">
    <h1 class="text-2xl font-bold tracking-tight">{{ $t('legal.privacy') }}</h1>
    <section class="space-y-1">
      <h2 class="text-lg font-semibold">{{ $t('legal.controller') }}</h2>
      <p>{{ legal.name }}, {{ legal.street }}, {{ legal.city }}, {{ legal.email }}</p>
    </section>
    <section v-for="section in sections" :key="section.title" class="space-y-2">
      <h2 class="text-lg font-semibold">{{ section.title }}</h2>
      <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
    </section>
  </main>
</template>
