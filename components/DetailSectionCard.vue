<script setup lang="ts">
// Single card shell for every section on the Objekt-Detailseite
// (pages/objekt/[platform]/[id].vue and its child components) — title always
// lives inside the card via CardHeader/CardTitle, never floating above it,
// so sections read as one consistent layout instead of a mix of
// title-above-card and title-inside-card patterns.
defineProps<{
  title?: string
  subtitle?: string
}>()
</script>

<template>
  <ShadcnCard class="detail-section-card gap-5">
    <ShadcnCardHeader>
      <ShadcnCardTitle class="text-xl font-semibold leading-tight md:text-2xl"><slot name="title">{{ title }}</slot></ShadcnCardTitle>
      <ShadcnCardDescription v-if="subtitle || $slots.subtitle" class="text-sm leading-relaxed text-foreground/80 md:text-base">
        <slot name="subtitle">{{ subtitle }}</slot>
      </ShadcnCardDescription>
      <ShadcnCardAction v-if="$slots.action"><slot name="action" /></ShadcnCardAction>
    </ShadcnCardHeader>
    <ShadcnCardContent class="text-base leading-relaxed text-card-foreground md:text-lg">
      <slot />
    </ShadcnCardContent>
  </ShadcnCard>
</template>
