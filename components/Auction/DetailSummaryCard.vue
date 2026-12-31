<script setup lang="ts">
import { statesOfficialValue } from '~/lib/official-value'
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

/** The lot's page; a source may state it relative to its portal (dk). */
function lotHref(url: string | null | undefined): string | undefined {
  const base = props.auction.sourcePlatform?.url
  return safeHref(url && base && URL.canParse(url, base) ? new URL(url, base).href : url)
}
</script>

<template>
  <DetailSectionCard :title="$t('objektDetail.auctionDataTitle')">
    <template v-if="auctionDataTranslating" #action>
      <TranslationPendingBadge />
    </template>
    <dl class="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 xl:grid-cols-2">
      <div class="col-span-full">
        <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t(statesOfficialValue(auction.platform) ? 'objektDetail.officialValue' : 'objektDetail.marketValue') }}</dt>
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
          <!-- The lot's own page; the portal only where the source has none (is-syslumenn). -->
          <a :href="lotHref(auction.detailUrlUpstream) ?? lotHref(auction.detailUrl) ?? safeHref(auction.sourcePlatform.url)" target="_blank" rel="noopener" class="underline underline-offset-2 hover:text-foreground">
            {{ auction.sourcePlatform.name }}
          </a>
        </dd>
      </div>
    </dl>
    <p v-if="displayExtraction?.biddingNotes" class="mt-4 text-xs text-muted-foreground">
      {{ $t('objektDetail.biddingNotes', { note: displayExtraction.biddingNotes }) }}
    </p>
    <div v-if="calendarEvent || flatAttachments.length > 0" class="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
      <ShadcnDropdownMenu v-if="calendarEvent">
        <ShadcnDropdownMenuTrigger as-child>
          <ShadcnButton variant="outline" size="sm" type="button" class="w-full">
            <CalendarPlus class="size-4" /> {{ $t('objektDetail.saveToCalendar') }} <ChevronDown class="size-4 opacity-50" />
          </ShadcnButton>
        </ShadcnDropdownMenuTrigger>
        <ShadcnDropdownMenuContent class="w-(--reka-dropdown-menu-trigger-width) min-w-64">
          <ShadcnDropdownMenuItem as-child>
            <a :href="googleCalendarUrl(calendarEvent)" target="_blank" rel="noopener"><CalendarPlus class="size-4" /> {{ $t('objektDetail.addToGoogleCalendar') }}</a>
          </ShadcnDropdownMenuItem>
          <ShadcnDropdownMenuItem as-child>
            <a :href="outlookCalendarUrl(calendarEvent)" target="_blank" rel="noopener"><CalendarPlus class="size-4" /> {{ $t('objektDetail.addToOutlookCalendar') }}</a>
          </ShadcnDropdownMenuItem>
          <ShadcnDropdownMenuItem as-child>
            <a :href="icsDataUrl(calendarEvent)" :download="icsFilename(auction.caseNumber)"><CalendarPlus class="size-4" /> {{ $t('objektDetail.downloadIcs') }}</a>
          </ShadcnDropdownMenuItem>
        </ShadcnDropdownMenuContent>
      </ShadcnDropdownMenu>

      <ShadcnDropdownMenu v-if="flatAttachments.length > 0">
        <ShadcnDropdownMenuTrigger as-child>
          <ShadcnButton variant="outline" size="sm" type="button" class="w-full">
            <FileText class="size-4" /> {{ $t('objektDetail.openFilesMenu') }} <ChevronDown class="size-4 opacity-50" />
          </ShadcnButton>
        </ShadcnDropdownMenuTrigger>
        <ShadcnDropdownMenuContent class="w-(--reka-dropdown-menu-trigger-width) min-w-64">
          <ShadcnDropdownMenuItem v-for="{ att, groupLabel } in flatAttachments" :key="att.fileId" as-child>
            <a :href="attachmentHref(att)" target="_blank" rel="noopener">
              <FileText class="size-4" />
              <span class="min-w-0 wrap-anywhere">{{ att.label || att.filename || groupLabel }}</span>
            </a>
          </ShadcnDropdownMenuItem>
        </ShadcnDropdownMenuContent>
      </ShadcnDropdownMenu>
    </div>
  </DetailSectionCard>
</template>
