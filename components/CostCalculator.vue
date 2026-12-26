<script setup lang="ts">
// Nebenkosten-/Kostenrechner für deutsche Zwangsversteigerungen — lebt auf der
// Objekt-Detailseite (ersetzt die frühere zusätzliche,
// nicht-interaktive "Erwerbsgebühren"-Card, die dieselbe Kostenaufstellung
// nur mit fixen Annahmen zeigte). Rein client-seitig — ruft nur die pure
// Funktion aus lib/auction-costs.ts auf.
import { BUNDESLAENDER, bundeslandFromRegion, calculateAuctionCosts, formatEur as formatEurWithLocale, type AuctionCostItem, type Bundesland } from '~/lib/auction-costs'

const props = defineProps<{
  /** Startwert fürs Bargebot-Feld — der tatsächliche Verkehrswert der Auktion. */
  marketValueEur: number | null
  /** `Auction.region` — bei DE-Crawlern exakt der Bundesland-Name, dient als Default. */
  region?: string | null
}>()

const { t } = useI18n()
const intlLocale = useIntlLocale()

const bargebot = ref<number>(props.marketValueEur ?? 0)
const bundesland = ref<Bundesland>(bundeslandFromRegion(props.region) ?? 'Nordrhein-Westfalen')
const tageBisZahlung = ref<number>(30)

const result = computed(() =>
  calculateAuctionCosts({
    bargebot: bargebot.value || 0,
    bundesland: bundesland.value,
    tageBisZahlung: tageBisZahlung.value || 0,
  }),
)

function formatEur(n: number): string {
  return formatEurWithLocale(n, intlLocale.value)
}

function itemNote(key: AuctionCostItem['key']): string | null {
  if (key === 'grunderwerbsteuer') {
    const rate = result.value.grunderwerbsteuerSatz.toLocaleString(intlLocale.value, { style: 'percent', maximumFractionDigits: 1 })
    return t('costCalculator.taxNote', { rate, state: result.value.bundesland })
  }
  if (key === 'zinsen') return t('costCalculator.daysNote', Math.max(0, tageBisZahlung.value || 0))
  if (key === 'maklerprovision' || key === 'notarkosten') return t('costCalculator.notApplicableNote')
  return null
}
</script>

<template>
  <DetailSectionCard :title="t('costCalculator.title')" :subtitle="t('costCalculator.intro')">
    <div class="grid gap-4 sm:grid-cols-3">
      <div class="space-y-2">
        <ShadcnLabel for="cost-calc-bargebot">{{ t('costCalculator.bargebot') }}</ShadcnLabel>
        <ShadcnInput
          id="cost-calc-bargebot"
          v-model.number="bargebot"
          type="number"
          min="0"
          step="1000"
        />
      </div>

      <div class="space-y-2">
        <ShadcnLabel for="cost-calc-bundesland">{{ t('costCalculator.bundesland') }}</ShadcnLabel>
        <ShadcnSelect v-model="bundesland">
          <ShadcnSelectTrigger id="cost-calc-bundesland" class="w-full">
            <ShadcnSelectValue />
          </ShadcnSelectTrigger>
          <ShadcnSelectContent>
            <ShadcnSelectItem v-for="b in BUNDESLAENDER" :key="b" :value="b">{{ b }}</ShadcnSelectItem>
          </ShadcnSelectContent>
        </ShadcnSelect>
      </div>

      <div class="space-y-2">
        <ShadcnLabel for="cost-calc-tage">{{ t('costCalculator.daysUntilPayment') }}</ShadcnLabel>
        <ShadcnInput
          id="cost-calc-tage"
          v-model.number="tageBisZahlung"
          type="number"
          min="0"
          step="1"
        />
      </div>
    </div>

    <dl class="mt-5 divide-y divide-border text-sm">
      <div v-for="item in result.items" :key="item.key" class="flex items-center justify-between gap-4 py-2">
        <div>
          <dt class="font-medium">{{ t(`costCalculator.items.${item.key}`) }}</dt>
          <dd v-if="itemNote(item.key)" class="text-xs text-muted-foreground">{{ itemNote(item.key) }}</dd>
        </div>
        <dd class="tabular-nums font-medium shrink-0">{{ formatEur(item.amountEur) }}</dd>
      </div>
      <div class="flex items-center justify-between gap-4 py-2 font-semibold">
        <dt>{{ t('costCalculator.totalAncillaryCosts') }}</dt>
        <dd class="tabular-nums">{{ formatEur(result.nebenkostenGesamtEur) }}</dd>
      </div>
      <div class="flex items-center justify-between gap-4 py-2 text-base font-bold">
        <dt>{{ t('costCalculator.totalCosts') }}</dt>
        <dd class="tabular-nums">{{ formatEur(result.gesamtkostenEur) }}</dd>
      </div>
    </dl>

    <p class="mt-4 text-xs text-muted-foreground">
      {{ t('costCalculator.disclaimer') }}
    </p>
  </DetailSectionCard>
</template>
