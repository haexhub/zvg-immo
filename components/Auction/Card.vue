<script setup lang="ts">
import { statesOfficialValue } from '~/lib/official-value'
import { useMediaQuery } from '@vueuse/core'
import { Heart } from '@lucide/vue'
import { Swiper, SwiperSlide } from 'swiper/vue'
import { Keyboard, Navigation } from 'swiper/modules'
import 'swiper/css'
import 'swiper/css/navigation'
import type { AuctionSummary } from '~/server/api/auctions.get'
import { displayAuctionAddress, displayAuctionTitle } from '~/lib/address-transliteration'
import { addressLines } from '~/lib/address-lines'
import { formatAuctionDay } from '~/lib/auction-time'
import { contentTargetLang } from '~/lib/content-language'

const props = withDefaults(defineProps<{
  auction: AuctionSummary
  inWatchlist?: boolean
  active?: boolean
}>(), {
  inWatchlist: false,
  active: false,
})

const emit = defineEmits<{
  (e: 'toggle-watchlist'): void
}>()

const intlLocale = useIntlLocale()
const { t, locale } = useI18n()
const { currency, eurToDisplay, nativeToDisplay } = useCurrencyDisplay()
const { formatArea } = useAuctionDetailFormatters()
const conditionLabel = useConditionLabel()
const propertyTypeLabel = usePropertyTypeLabel()

// Stored LLM translation, else a Latin transliteration of a Cyrillic address:
// list views never call the translation endpoint themselves.
const cardText = computed(() => {
  const lang = contentTargetLang(locale.value)
  const a = props.auction
  return {
    title: lang ? displayAuctionTitle(a, lang) : a.title,
    address: lang ? displayAuctionAddress(a, lang) : a.address,
  }
})

const heading = computed(() => cardText.value.address || cardText.value.title || t('search.unknownPropertyType'))
const headingLines = computed(() => addressLines(heading.value))

function cardAltBase(): string {
  return cardText.value.title || cardText.value.address || t('search.unknownPropertyType')
}

function detailPath(a: AuctionSummary): string {
  return `/objekt/${encodeURIComponent(a.platform)}/${encodeURIComponent(a.externalId)}`
}

// The whole card is a link so clicking the photo opens the detail page too,
// but the swiper arrows and the watchlist toggle must keep their own click
// behavior instead of navigating away. The router's own click handler runs
// before this one, so the toggle also prevents the default at its button;
// Swiper does the same for its arrows.
function onCardClick(event: MouseEvent): void {
  const target = event.target as HTMLElement
  if (target.closest('.swiper-button-prev, .swiper-button-next, [data-watchlist-toggle]')) {
    event.preventDefault()
  }
}

function formatMoney(amount: number, code: string, currencyDisplay: 'symbol' | 'code' = 'symbol'): string {
  return amount.toLocaleString(intlLocale.value, { style: 'currency', currency: code, currencyDisplay, maximumFractionDigits: 0 })
}

const marketValue = computed<string | null>(() => {
  const converted = eurToDisplay(props.auction.marketValueEur)
  return converted != null ? formatMoney(converted, currency.value) : props.auction.marketValueText
})

// The auction itself runs in its native currency, so that amount is named
// whenever the price above it is a conversion. Built from the parsed amount:
// the source's own text often carries a whole sentence around it. With the
// currency code, since "kr" and "$" stand for several currencies.
const originalPrice = computed<string | null>(() => {
  const a = props.auction
  const native = a.currency ?? 'EUR'
  if (native === currency.value || eurToDisplay(a.marketValueEur) == null) return null
  // German-court-style platforms set only the EUR amount.
  const amount = a.marketValue ?? (native === 'EUR' ? a.marketValueEur : null)
  return amount != null ? formatMoney(amount, native, 'code') : a.marketValueText
})

// Online-bidding-style platforms (Biddit, si, fi, hu, pl, boe, ca,
// us-bid4assets) additionally publish a starting/current bid — German-court-
// style platforms (zvg-portal, at, ...) never set these. Prefer the live
// currentBid over startingBid.
const bid = computed<{ amount: string; label: string } | null>(() => {
  const a = props.auction
  const converted = nativeToDisplay(a.currentBid ?? a.startingBid, a.currency)
  if (converted == null) return null
  return {
    amount: formatMoney(converted, currency.value),
    label: t(a.currentBid != null ? 'search.currentBid' : 'search.startingBid'),
  }
})

const propertyType = computed(() => props.auction.extraction?.propertyType ? propertyTypeLabel(props.auction.extraction.propertyType) : null)
const auctionDay = computed(() => props.auction.auctionDateIso ? formatAuctionDay(props.auction.auctionDateIso, intlLocale.value) : null)
const areas = computed<string[]>(() => {
  const { livingAreaSqm, landAreaSqm } = props.auction.extraction ?? {}
  return [
    livingAreaSqm != null ? t('search.cardLivingArea', { value: formatArea(livingAreaSqm) }) : null,
    landAreaSqm != null ? t('search.cardLandArea', { value: formatArea(landAreaSqm) }) : null,
  ].filter((area) => area != null)
})

const swiperModules = [Navigation, Keyboard]

// Below `sm`, cards are shown two-up in a horizontal-scroll rail — a
// swipeable gallery there fights the rail's own swipe gesture, so mobile
// gets a single static photo instead of the Swiper carousel. SSR and the
// pre-mount client render always use the static image (the server cannot know the width),
// so hydration is consistent regardless of viewport; Swiper only mounts
// once isMounted flips true and the real viewport comes back desktop.
const isMounted = ref(false)
onMounted(() => {
  isMounted.value = true
})
const isGallery = useMediaQuery('(min-width: 640px)')
</script>

<template>
  <article
    class="group h-full flex flex-col"
    :class="{ 'opacity-60': props.auction.cancelled }"
  >
    <NuxtLink
      :to="detailPath(props.auction)"
      class="h-full flex flex-col rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      @click="onCardClick"
    >
      <div
        class="relative rounded-2xl overflow-hidden"
        :class="{ 'ring-2 ring-primary': props.active }"
      >
        <Swiper
          v-if="isMounted && isGallery && props.auction.galleryUrls.length > 0"
          :modules="swiperModules"
          :navigation="props.auction.galleryUrls.length > 1"
          :keyboard="{ enabled: true }"
          :loop="props.auction.galleryUrls.length > 1"
          :lazy-preload-prev-next="0"
          class="auction-card-swiper aspect-square w-full overflow-hidden bg-muted"
        >
          <SwiperSlide v-for="(url, i) in props.auction.galleryUrls" :key="url">
            <img
              :src="url"
              :alt="t('lotPopover.photoAlt', { n: i + 1, title: cardAltBase() })"
              class="h-full w-full object-cover"
              referrerpolicy="no-referrer"
              :loading="i === 0 ? 'eager' : 'lazy'"
              :fetchpriority="i === 0 ? 'high' : 'auto'"
            >
          </SwiperSlide>
        </Swiper>
        <img
          v-else-if="props.auction.galleryUrls.length > 0"
          :src="props.auction.galleryUrls[0]"
          :alt="t('lotPopover.photoAlt', { n: 1, title: cardAltBase() })"
          class="aspect-square w-full object-cover bg-muted"
          referrerpolicy="no-referrer"
          loading="eager"
          fetchpriority="high"
        >
        <img
          v-else
          src="/images/no-photo.svg"
          :alt="$t('search.noPhoto')"
          class="aspect-square w-full bg-muted object-contain p-10"
        >
        <ShadcnBadge v-if="props.auction.cancelled" variant="destructive" class="absolute left-2.5 top-3 z-10 rounded-full px-2 py-1">{{ $t('search.cancelledBadge') }}</ShadcnBadge>
        <ShadcnBadge v-else-if="props.auction.extraction?.condition" variant="secondary" class="absolute left-2.5 top-3 z-10 max-w-[calc(100%-3.25rem)] rounded-full bg-background/90 px-2 py-1">
          <span class="truncate">{{ conditionLabel(props.auction.extraction.condition) }}</span>
        </ShadcnBadge>
        <ShadcnButton
          variant="plain"
          size="none"
          type="button"
          data-watchlist-toggle
          class="haex-dense absolute right-1 top-1.5 z-10 size-9 justify-center rounded-full transition-transform hover:scale-110"
          :aria-label="props.inWatchlist ? $t('search.removeFromWatchlist') : $t('search.addToWatchlist')"
          :title="props.inWatchlist ? $t('search.removeFromWatchlist') : $t('search.addToWatchlist')"
          @click.prevent="emit('toggle-watchlist')"
        >
          <Heart class="size-6 stroke-white" :class="props.inWatchlist ? 'fill-red-500' : 'fill-black/50'" />
        </ShadcnButton>
      </div>

      <!-- Every row keeps its height, filled or not, so prices and details line
           up across a row of cards. What only some auctions have comes last. -->
      <div class="mt-2.5 flex flex-col gap-0.5 px-1 text-xs text-muted-foreground *:min-h-lh">
        <p class="truncate text-sm font-semibold text-foreground" :title="heading">{{ headingLines[0] }}</p>
        <p class="truncate" :title="heading">{{ headingLines[1] }}</p>
        <!-- Amount before label: in a narrow card the label is what gets cut. -->
        <p class="truncate tabular-nums" :title="auction.marketValueText ?? marketValue ?? undefined">
          <span class="text-sm font-semibold text-foreground">{{ marketValue ?? bid?.amount ?? '–' }}</span>
          <span v-if="!marketValue && bid" class="ml-1">{{ bid.label }}</span>
          <span v-else-if="marketValue && statesOfficialValue(auction.platform)" class="ml-1">{{ $t('search.officialValue') }}</span>
        </p>
        <p class="flex gap-1">
          <span v-if="propertyType" class="truncate" :title="propertyType">{{ propertyType }}</span>
          <span v-if="propertyType && auctionDay" aria-hidden="true">·</span>
          <span v-if="auctionDay" class="shrink-0">{{ auctionDay }}</span>
        </p>
        <!-- Below each other on phones, where both do not fit in one line. -->
        <p class="flex max-sm:min-h-[2lh] max-sm:flex-col sm:gap-0.5">
          <template v-for="(area, i) in areas" :key="area">
            <span v-if="i > 0" aria-hidden="true" class="max-sm:hidden">·</span>
            <span class="truncate" :title="area">{{ area }}</span>
          </template>
        </p>
        <p v-if="originalPrice" class="line-clamp-2 wrap-anywhere tabular-nums" :title="auction.marketValueText ?? undefined">{{ $t('search.original', { value: originalPrice }) }}</p>
        <p v-if="bid && marketValue" class="tabular-nums">{{ bid.amount }} {{ bid.label }}</p>
      </div>
    </NuxtLink>
  </article>
</template>

<style scoped>
/* Round buttons that appear with the pointer or keyboard focus. Touch screens swipe. */
.auction-card-swiper {
  --swiper-navigation-size: 0.75rem;
  --swiper-navigation-sides-offset: 0.5rem;
}
.auction-card-swiper :deep(.swiper-button-prev),
.auction-card-swiper :deep(.swiper-button-next) {
  width: 2rem;
  height: 2rem;
  margin-top: -1rem;
  border-radius: 9999px;
  background: var(--background);
  color: var(--foreground);
  opacity: 0;
  transition: opacity 150ms;
}
.auction-card-swiper :deep(.swiper-button-prev svg),
.auction-card-swiper :deep(.swiper-button-next svg) {
  width: 0.75rem;
  height: 0.75rem;
}
.group:hover .auction-card-swiper :deep(.swiper-button-prev),
.group:hover .auction-card-swiper :deep(.swiper-button-next),
.group:has(:focus-visible) .auction-card-swiper :deep(.swiper-button-prev),
.group:has(:focus-visible) .auction-card-swiper :deep(.swiper-button-next) {
  opacity: 0.9;
}
@media (hover: none) {
  .auction-card-swiper :deep(.swiper-button-prev),
  .auction-card-swiper :deep(.swiper-button-next) {
    display: none;
  }
}
</style>
