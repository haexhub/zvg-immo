<script setup lang="ts">
const { currency, setPreferredCurrency, availableCurrencies } = useCurrencyDisplay()
</script>

<template>
  <ShadcnSelect :model-value="currency" @update:model-value="setPreferredCurrency(String($event))">
    <ShadcnSelectTrigger class="w-auto gap-2 bg-card" :aria-label="$t('currencySwitcher.label')">
      <ShadcnSelectValue>{{ currency }}</ShadcnSelectValue>
    </ShadcnSelectTrigger>
    <ShadcnSelectContent>
      <ShadcnSelectItem v-for="c in availableCurrencies" :key="c" :value="c">{{ c }}</ShadcnSelectItem>
    </ShadcnSelectContent>
  </ShadcnSelect>
</template>
