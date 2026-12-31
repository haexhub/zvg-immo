<script setup lang="ts">
import type { AuctionResult } from '~/types/auction-result'
import { provisionalNoteKey, resultLabelKey, surchargePercent } from '~/lib/auction-result'
import { safeHref } from '~/lib/utils'
import { useAuctionDetailFormatters } from '~/composables/useAuctionDetailFormatters'

// What an ended auction went for, or that nobody bid.
const props = defineProps<{
  result: AuctionResult
  startingBid: number | null | undefined
  detailUrl: string | null
}>()

const { formatNative, formatPercent, formatShortDate } = useAuctionDetailFormatters()

// An offer can be a few cents, which whole euros would show as 0.
const amount = computed(() => formatNative(
  props.result.price,
  props.result.currency,
  Number.isInteger(props.result.price) ? 0 : 2,
))
// A bare highest bid comes with no starting bid it could be measured against:
// Spain's "valor subasta" is a reference value that bids may stay far below.
const surcharge = computed(() => props.result.outcome === 'highest_bid' ? null : surchargePercent(
  props.result.price,
  props.startingBid,
  props.result.rental,
  props.result.inclExtras,
))
</script>

<template>
  <DetailSectionCard :title="$t('objektDetail.result.title')">
    <p class="font-medium">{{ $t(resultLabelKey(result.outcome, result.rental)) }}</p>
    <p v-if="amount" class="text-3xl font-bold tabular-nums">{{ amount }}</p>
    <p v-if="amount && result.inclExtras" class="text-sm">{{ $t('objektDetail.result.inclExtras') }}</p>
    <p v-if="result.provisional" class="text-sm">{{ $t(provisionalNoteKey(result.outcome)) }}</p>
    <p v-if="surcharge != null" class="text-sm tabular-nums">{{ $t('objektDetail.result.surcharge', { percent: formatPercent(surcharge) }) }}</p>
    <p class="mt-3 text-xs text-muted-foreground">{{ $t('objektDetail.result.checkedAt', { date: formatShortDate(result.checkedAt) }) }}</p>
    <a v-if="safeHref(detailUrl)" :href="safeHref(detailUrl)" target="_blank" rel="noopener" class="text-sm underline underline-offset-2">
      {{ $t('objektDetail.result.source') }}
    </a>
  </DetailSectionCard>
</template>
