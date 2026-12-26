<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { Heart } from '@lucide/vue'
import { Swiper, SwiperSlide } from 'swiper/vue'
import { Keyboard, Navigation } from 'swiper/modules'
import 'swiper/css'
import 'swiper/css/navigation'
import type { AuctionSummary } from '~/server/api/auctions.get'
import { displayAuctionAddress, displayAuctionTitle } from '~/lib/address-transliteration'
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

function formatPrice(marketValueEur: number | null): string {
  const converted = eurToDisplay(marketValueEur)
  if (converted == null) return '–'
  return converted.toLocaleString(intlLocale.value, { style: 'currency', currency: currency.value, maximumFractionDigits: 0 })
}

// Shown alongside the converted figure whenever the auction's native
// currency differs from the viewer's display currency (including a
// EUR-native auction viewed in a non-EUR currency) — see i18n design doc
// Baustein C: "Original + konvertierter Nutzerwert, die Versteigerung läuft
// in der Originalwährung".
function originalPriceText(a: AuctionSummary): string | null {
  return a.marketValueText ?? null
}
function hasPrice(a: AuctionSummary): boolean {
  return eurToDisplay(a.marketValueEur) != null || !!a.marketValueText
}
function showOriginalPrice(a: AuctionSummary): boolean {
  return originalPriceText(a) != null
    && eurToDisplay(a.marketValueEur) != null
    && (a.currency ?? 'EUR') !== currency.value
}

// Online-bidding-style platforms (Biddit, si, fi, hu, pl, boe, ca,
// us-bid4assets) additionally publish a starting/current bid — German-court-
// style platforms (zvg-portal, at, ...) never set these, so this stays
// null/false there and the card looks exactly as before. Prefer the live
// currentBid over startingBid, matching the price row's own
// marketValueEur-over-marketValueText precedence.
function bidLine(a: AuctionSummary): string | null {
  const amount = a.currentBid ?? a.startingBid
  if (amount == null) return null
  const converted = nativeToDisplay(amount, a.currency)
  if (converted == null) return null
  return converted.toLocaleString(intlLocale.value, { style: 'currency', currency: currency.value, maximumFractionDigits: 0 })
}

// Dates and areas stay in one piece when their line wraps.
function unbroken(text: string): string {
  return text.replaceAll(' ', '\u00A0')
}

function kindLine(a: AuctionSummary): string | null {
  const parts: string[] = []
  if (a.extraction?.propertyType) parts.push(propertyTypeLabel(a.extraction.propertyType))
  if (a.auctionDateIso) parts.push(unbroken(formatAuctionDay(a.auctionDateIso, intlLocale.value)))
  return parts.join(' · ') || null
}

function sizeLine(a: AuctionSummary): string | null {
  const parts: string[] = []
  if (a.extraction?.livingAreaSqm != null) parts.push(unbroken(t('search.cardLivingArea', { value: formatArea(a.extraction.livingAreaSqm) })))
  if (a.extraction?.landAreaSqm != null) parts.push(unbroken(t('search.cardLandArea', { value: formatArea(a.extraction.landAreaSqm) })))
  return parts.join(' · ') || null
}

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

      <div class="mt-2.5 flex flex-col gap-0.5 px-1 text-xs wrap-anywhere text-muted-foreground">
        <p class="line-clamp-2 text-sm font-semibold leading-tight text-foreground">{{ cardText.address || cardText.title || $t('search.unknownPropertyType') }}</p>
        <p v-if="kindLine(props.auction)">{{ kindLine(props.auction) }}</p>
        <p v-if="sizeLine(props.auction)">{{ sizeLine(props.auction) }}</p>
        <p v-if="hasPrice(props.auction) || !bidLine(props.auction)" class="line-clamp-3 tabular-nums" :title="originalPriceText(props.auction) ?? undefined">
          <span class="text-sm font-semibold text-foreground">{{ eurToDisplay(props.auction.marketValueEur) != null ? formatPrice(props.auction.marketValueEur) : (props.auction.marketValueText ?? '–') }}</span>
          <template v-if="showOriginalPrice(props.auction)"> · {{ originalPriceText(props.auction) }}</template>
        </p>
        <p v-if="bidLine(props.auction)" :class="{ 'text-sm font-semibold text-foreground': !hasPrice(props.auction) }">
          {{ $t(props.auction.currentBid != null ? 'search.currentBid' : 'search.startingBid', { value: bidLine(props.auction) }) }}
        </p>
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
