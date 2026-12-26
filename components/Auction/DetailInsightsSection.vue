<script setup lang="ts">
import type { AuctionDetail } from '~/server/api/auction/[platform]/[id].get'
import { useAuctionDetailFormatters } from '~/composables/useAuctionDetailFormatters'

const props = defineProps<{
  extraction: AuctionDetail['extraction'] | null
  defectsTranslating: boolean
  encumbrancesTranslating: boolean
  constructionTranslating: boolean
  locationCharacterTranslating: boolean
  planningNotesTranslating: boolean
  parcelsTranslating: boolean
}>()

const { t } = useI18n()
const { formatArea, formatLandValue } = useAuctionDetailFormatters()

const planningNotesHasContent = computed(() => {
  const p = props.extraction?.planningNotes
  return !!p && (
    p.monumentProtection != null ||
    p.contamination != null ||
    p.developmentPlan != null ||
    p.landConsolidation != null ||
    p.developmentCharges != null ||
    p.redevelopmentArea != null ||
    p.conservationArea != null
  )
})

const defectItems = computed(() => props.extraction?.insights?.defects ?? [])
const encumbranceItems = computed(() => props.extraction?.insights?.encumbrances ?? [])
const landValueInsight = computed(() => props.extraction?.insights?.landValueEurPerSqm ?? null)
const constructionInsight = computed(() => props.extraction?.insights?.construction?.trim() ?? '')
const locationCharacterInsight = computed(() => props.extraction?.insights?.locationCharacter?.trim() ?? '')
const landParcelItems = computed(() => props.extraction?.planningNotes?.landParcels ?? [])

// One line for everything the listing is silent about, instead of a card each.
const missingTopics = computed(() => [
  { label: t('objektDetail.defectsTitle'), present: defectItems.value.length > 0 },
  { label: t('objektDetail.encumbrancesTitle'), present: encumbranceItems.value.length > 0 },
  { label: t('objektDetail.landValueTitle'), present: landValueInsight.value != null },
  { label: t('objektDetail.constructionTitle'), present: !!constructionInsight.value },
  { label: t('objektDetail.neighborhoodCharacter'), present: !!locationCharacterInsight.value },
  { label: t('objektDetail.planningNotesTitle'), present: planningNotesHasContent.value },
  { label: t('objektDetail.parcelsTitle'), present: landParcelItems.value.length > 0 },
].filter((topic) => !topic.present).map((topic) => topic.label))
</script>

<template>
  <div class="space-y-6">
    <DetailSectionCard v-if="defectItems.length" :title="$t('objektDetail.defectsTitle')">
      <template v-if="defectsTranslating" #action>
        <TranslationPendingBadge />
      </template>
      <ul class="list-disc list-inside space-y-1 text-sm text-foreground/90">
        <li v-for="(defect, i) in defectItems" :key="i">{{ defect }}</li>
      </ul>
    </DetailSectionCard>

    <DetailSectionCard v-if="encumbranceItems.length" :title="$t('objektDetail.encumbrancesTitle')">
      <template v-if="encumbrancesTranslating" #action>
        <TranslationPendingBadge />
      </template>
      <ul class="list-disc list-inside space-y-1 text-sm text-foreground/90">
        <li v-for="(encumbrance, i) in encumbranceItems" :key="i">{{ encumbrance }}</li>
      </ul>
    </DetailSectionCard>

    <DetailSectionCard v-if="landValueInsight != null" :title="$t('objektDetail.landValueTitle')">
      <p class="text-sm font-medium tabular-nums">{{ formatLandValue(landValueInsight) }}</p>
    </DetailSectionCard>

    <DetailSectionCard v-if="constructionInsight" :title="$t('objektDetail.constructionTitle')">
      <template v-if="constructionTranslating" #action>
        <TranslationPendingBadge />
      </template>
      <p class="whitespace-pre-line text-sm text-foreground/90 leading-relaxed">{{ constructionInsight }}</p>
    </DetailSectionCard>

    <DetailSectionCard v-if="locationCharacterInsight" :title="$t('objektDetail.neighborhoodCharacter')">
      <template v-if="locationCharacterTranslating" #action>
        <TranslationPendingBadge />
      </template>
      <p class="whitespace-pre-line text-sm text-foreground/90 leading-relaxed">{{ locationCharacterInsight }}</p>
    </DetailSectionCard>

    <DetailSectionCard v-if="planningNotesHasContent" :title="$t('objektDetail.planningNotesTitle')">
      <template v-if="planningNotesTranslating" #action>
        <TranslationPendingBadge />
      </template>
      <dl class="space-y-2 text-sm">
        <div v-if="extraction?.planningNotes?.monumentProtection">
          <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.monumentProtection') }}</dt>
          <dd class="text-foreground/90">{{ extraction.planningNotes.monumentProtection }}</dd>
        </div>
        <div v-if="extraction?.planningNotes?.contamination">
          <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.contamination') }}</dt>
          <dd class="text-foreground/90">{{ extraction.planningNotes.contamination }}</dd>
        </div>
        <div v-if="extraction?.planningNotes?.developmentPlan">
          <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.developmentPlan') }}</dt>
          <dd class="text-foreground/90">{{ extraction.planningNotes.developmentPlan }}</dd>
        </div>
        <div v-if="extraction?.planningNotes?.landConsolidation">
          <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.landConsolidation') }}</dt>
          <dd class="text-foreground/90">{{ extraction.planningNotes.landConsolidation }}</dd>
        </div>
        <div v-if="extraction?.planningNotes?.developmentCharges">
          <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.developmentCharges') }}</dt>
          <dd class="text-foreground/90">{{ extraction.planningNotes.developmentCharges }}</dd>
        </div>
        <div v-if="extraction?.planningNotes?.redevelopmentArea">
          <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.redevelopmentArea') }}</dt>
          <dd class="text-foreground/90">{{ extraction.planningNotes.redevelopmentArea }}</dd>
        </div>
        <div v-if="extraction?.planningNotes?.conservationArea">
          <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ $t('objektDetail.conservationArea') }}</dt>
          <dd class="text-foreground/90">{{ extraction.planningNotes.conservationArea }}</dd>
        </div>
      </dl>
    </DetailSectionCard>

    <DetailSectionCard v-if="landParcelItems.length" :title="$t('objektDetail.parcelsTitle')">
      <template v-if="parcelsTranslating" #action>
        <TranslationPendingBadge />
      </template>
      <ul class="space-y-2 text-sm">
        <li v-for="(parcel, i) in landParcelItems" :key="i" class="flex items-baseline justify-between gap-3">
          <span class="font-medium">{{ parcel.label }}</span>
          <span class="text-foreground/90 text-right">
            <span v-if="parcel.areaSqm != null" class="tabular-nums">{{ formatArea(parcel.areaSqm) }}</span>
            <span v-if="parcel.use" class="block text-xs text-muted-foreground">{{ parcel.use }}</span>
          </span>
        </li>
      </ul>
    </DetailSectionCard>

    <p v-if="missingTopics.length" class="rounded-xl border border-dashed px-6 py-4 text-sm text-muted-foreground">
      {{ $t('objektDetail.noInformationOn', { topics: missingTopics.join(', ') }) }}
    </p>
  </div>
</template>
