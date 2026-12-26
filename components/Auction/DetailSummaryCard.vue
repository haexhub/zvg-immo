<script setup lang="ts">
import type { Attachment } from '~/types/auction'
import type { AuctionDetail } from '~/server/api/auction/[platform]/[id].get'
import { ATTACHMENT_KIND_ORDER } from '~/lib/auction-constants'
import { safeHref } from '~/lib/utils'
import { googleCalendarUrl, icsDataUrl, outlookCalendarUrl } from '~/lib/calendar-links'
import { useAuctionDetailFormatters } from '~/composables/useAuctionDetailFormatters'
import { CalendarPlus, ChevronDown, FileText } from '@lucide/vue'

// Price, date, court and the two actions of the detail page: the column that
// stays in view beside the content on wide screens, the first card otherwise.
const props = defineProps<{
  auction: AuctionDetail
  displayTitle: string | null
  displayAddress: string | null
  displayExtraction: AuctionDetail['extraction'] | null
  auctionDataTranslating: boolean
}>()

const { t } = useI18n()
const attachmentKindLabelFn = useAttachmentKindLabel()
const { currency, formatPrice, formatNative, formatDate, icsFilename } = useAuctionDetailFormatters()

const groupedAttachments = computed<Array<{ kind: string, label: string, items: Attachment[] }>>(() => {
  const byKind = new Map<string, Attachment[]>()
  for (const att of props.auction.attachments) {
    const list = byKind.get(att.kind) ?? []
    list.push(att)
    byKind.set(att.kind, list)
  }
  return ATTACHMENT_KIND_ORDER
    .filter((kind) => byKind.has(kind))
    .map((kind) => ({ kind, label: attachmentKindLabelFn(kind, kind), items: byKind.get(kind)! }))
})

const flatAttachments = computed(() => groupedAttachments.value.flatMap(
  (group) => group.items.map((att) => ({ att, groupLabel: group.label })),
))

const calendarEvent = computed(() => {
  if (!props.auction.auctionDateIso) return null
  return {
    title: props.displayTitle ?? t('objektDetail.untitled'),
    description: `${props.auction.authority} · ${props.auction.caseNumber}`,
    location: props.displayAddress ?? undefined,
    startIso: props.auction.auctionDateIso,
    country: props.auction.country,
  }
})

function showOriginalPrice(): boolean {
  return !!props.auction.marketValueText && (props.auction.currency ?? 'EUR') !== currency.value
}

function attachmentHref(att: Attachment): string | undefined {
  if (props.auction.platform === 'bg-zapori') {
    return `/api/bg-zapori-document/${encodeURIComponent(props.auction.externalId)}/${encodeURIComponent(att.fileId)}`
  }
  if (props.auction.platform === 'dga-ag' && att.kind === 'appraisal') {
    return `/api/dga-ag-document/${encodeURIComponent(props.auction.externalId)}`
  }
  return safeHref(att.proxyUrl)
}
</script>

<template>
  <DetailSectionCard :title="$t('objektDetail.auctionDataTitle')">
    <template v-if="auctionDataTranslating" #action>
      <TranslationPendingBadge />
    </template>
    <dl class="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 xl:grid-cols-2">
      <div class="col-span-full">
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.marketValue') }}</dt>
        <dd class="text-3xl font-bold tabular-nums">{{ formatPrice(auction.marketValueEur) }}</dd>
        <dd v-if="showOriginalPrice()" class="text-xs text-muted-foreground">
          {{ $t('objektDetail.original', { value: auction.marketValueText }) }}
        </dd>
      </div>
      <div class="xl:col-span-full">
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.versteigerungstermin') }}</dt>
        <dd class="text-sm font-medium">{{ formatDate(auction.auctionDateIso, auction.auctionDateText) }}</dd>
      </div>
      <div v-if="auction.startingBid != null">
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.startingBid') }}</dt>
        <dd class="text-sm font-medium tabular-nums">{{ formatNative(auction.startingBid, auction.currency) }}</dd>
      </div>
      <div v-if="auction.currentBid != null">
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.currentBid') }}</dt>
        <dd class="text-sm font-medium tabular-nums">{{ formatNative(auction.currentBid, auction.currency) }}</dd>
      </div>
      <div v-if="displayExtraction?.securityDeposit != null">
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.securityDeposit') }}</dt>
        <dd class="text-sm font-medium tabular-nums">{{ formatNative(displayExtraction.securityDeposit, auction.currency) }}</dd>
      </div>
      <div>
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.authority') }}</dt>
        <dd class="text-sm font-medium">{{ auction.authority }}</dd>
      </div>
      <div>
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.caseNumber') }}</dt>
        <dd class="text-sm font-mono">{{ auction.caseNumber }}</dd>
      </div>
      <div v-if="auction.sourcePlatform" class="xl:col-span-full">
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.source') }}</dt>
        <dd class="text-sm font-medium">
          <a :href="safeHref(auction.sourcePlatform.url)" target="_blank" rel="noopener" class="underline underline-offset-2 hover:text-foreground">
            {{ auction.sourcePlatform.name }}
          </a>
        </dd>
      </div>
    </dl>
    <p v-if="displayExtraction?.biddingNotes" class="mt-4 text-xs text-muted-foreground">
      {{ $t('objektDetail.biddingNotes', { note: displayExtraction.biddingNotes }) }}
    </p>
    <div v-if="calendarEvent || flatAttachments.length > 0" class="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
      <details v-if="calendarEvent" class="group relative">
        <summary
          class="flex h-8 cursor-pointer list-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border bg-background px-3 text-sm font-medium shadow-xs outline-none transition-all hover:bg-hover hover:text-hover-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-3 dark:bg-input/30 dark:border-input dark:hover:bg-input/50 [&::-webkit-details-marker]:hidden"
        >
          <CalendarPlus class="h-4 w-4" />
          <span>{{ $t('objektDetail.saveToCalendar') }}</span>
          <ChevronDown class="h-4 w-4 opacity-50 transition-transform group-open:rotate-180" />
        </summary>
        <div class="absolute inset-x-0 z-50 mt-2 max-h-80 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <a :href="googleCalendarUrl(calendarEvent)" target="_blank" rel="noopener" class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-hover hover:text-hover-foreground focus:bg-hover focus:text-hover-foreground">
            <CalendarPlus class="h-4 w-4 text-muted-foreground" /> {{ $t('objektDetail.addToGoogleCalendar') }}
          </a>
          <a :href="outlookCalendarUrl(calendarEvent)" target="_blank" rel="noopener" class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-hover hover:text-hover-foreground focus:bg-hover focus:text-hover-foreground">
            <CalendarPlus class="h-4 w-4 text-muted-foreground" /> {{ $t('objektDetail.addToOutlookCalendar') }}
          </a>
          <a :href="icsDataUrl(calendarEvent)" :download="icsFilename(auction.caseNumber)" class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-hover hover:text-hover-foreground focus:bg-hover focus:text-hover-foreground">
            <CalendarPlus class="h-4 w-4 text-muted-foreground" /> {{ $t('objektDetail.downloadIcs') }}
          </a>
        </div>
      </details>

      <details v-if="flatAttachments.length > 0" class="group relative">
        <summary
          class="flex h-8 cursor-pointer list-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border bg-background px-3 text-sm font-medium shadow-xs outline-none transition-all hover:bg-hover hover:text-hover-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-3 dark:bg-input/30 dark:border-input dark:hover:bg-input/50 [&::-webkit-details-marker]:hidden"
        >
          <FileText class="h-4 w-4" />
          <span>{{ $t('objektDetail.openFilesMenu') }}</span>
          <ChevronDown class="h-4 w-4 opacity-50 transition-transform group-open:rotate-180" />
        </summary>
        <div class="absolute inset-x-0 z-50 mt-2 max-h-80 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <a
            v-for="{ att, groupLabel } in flatAttachments"
            :key="att.fileId"
            :href="attachmentHref(att)"
            target="_blank"
            rel="noopener"
            class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-hover hover:text-hover-foreground focus:bg-hover focus:text-hover-foreground"
          >
            <FileText class="h-4 w-4 text-muted-foreground" />
            <span class="min-w-0 truncate">{{ att.label || att.filename || groupLabel }}</span>
          </a>
        </div>
      </details>
    </div>
  </DetailSectionCard>
</template>
