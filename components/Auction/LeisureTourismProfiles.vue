<script setup lang="ts">
// GIS WP-8 (docs/plans/2026-08-04-gis-wp8-lagebeschreibung.md): renders the
// two Nutzungsprofile from server/utils/leisure-tourism-profile.ts. Every
// criterion is always shown, including a "gering" band from a NULL distance
// — hiding it would repeat the doc's warned-against pitfall of quietly
// dropping "nothing of this kind nearby" instead of stating it.
import type { LeisureTourismCriterion, LeisureTourismProfiles, ProfileLabel } from '~/server/utils/leisure-tourism-profile'
import { useAuctionDetailFormatters } from '~/composables/useAuctionDetailFormatters'

const props = defineProps<{ profiles: LeisureTourismProfiles }>()

const { t } = useI18n()
const { formatDistance } = useAuctionDetailFormatters()

const PROFILE_KEYS = ['eigennutzung', 'wirtschaftlich'] as const
const activeProfile = ref<(typeof PROFILE_KEYS)[number]>('eigennutzung')
const current = computed(() => props.profiles[activeProfile.value])

function selectProfile(key: (typeof PROFILE_KEYS)[number]): void {
  activeProfile.value = key
}

function onTabKeydown(event: KeyboardEvent, key: (typeof PROFILE_KEYS)[number]): void {
  const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (direction === 0) return

  event.preventDefault()
  const nextIndex = (PROFILE_KEYS.indexOf(key) + direction + PROFILE_KEYS.length) % PROFILE_KEYS.length
  const nextKey = PROFILE_KEYS[nextIndex]!
  selectProfile(nextKey)
  requestAnimationFrame(() => document.getElementById(`leisure-tourism-tab-${nextKey}`)?.focus())
}

function bandLabel(band: ProfileLabel): string {
  return t(`objektDetail.leisureTourismBand.${band}`)
}

function bandClass(band: ProfileLabel): string {
  if (band === 'sehr_gut') return 'border-success/30 bg-success/10 text-success'
  if (band === 'gut') return 'border-border bg-muted text-foreground'
  if (band === 'maessig') return 'border-warning/30 bg-warning/10 text-warning'
  return 'border-border text-muted-foreground'
}

interface CriterionRow {
  key: string
  label: string
  criterion: LeisureTourismCriterion
  isCount: boolean
}

const criteriaRows = computed<CriterionRow[]>(() => {
  const c = current.value.criteria
  if (!c) return []
  const waterLabelKey = c.wasser.source === 'sea'
    ? 'leisureTourismSea'
    : c.wasser.source === 'swimming'
      ? 'leisureTourismSwimming'
      : 'leisureTourismWater'
  return [
    { key: 'ski', label: t('objektDetail.leisureTourismSki'), criterion: c.ski, isCount: false },
    { key: 'wasser', label: t(`objektDetail.${waterLabelKey}`), criterion: c.wasser, isCount: false },
    { key: 'wandern', label: t('objektDetail.leisureTourismHiking'), criterion: c.wandern, isCount: false },
    { key: 'tourismusDichte', label: t('objektDetail.leisureTourismDensity'), criterion: c.tourismusDichte, isCount: true },
    { key: 'sehenswuerdigkeiten', label: t('objektDetail.leisureTourismAttractions'), criterion: c.sehenswuerdigkeiten, isCount: true },
  ]
})

function formatCriterionValue(row: CriterionRow): string {
  if (row.isCount) return row.criterion.value == null ? '–' : String(row.criterion.value)
  return formatDistance(row.criterion.value)
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap gap-2" role="tablist">
      <ShadcnButton
        v-for="key in PROFILE_KEYS"
        :id="`leisure-tourism-tab-${key}`"
        :key="key"
        variant="plain"
        size="none"
        type="button"
        role="tab"
        :aria-selected="activeProfile === key"
        :aria-controls="`leisure-tourism-panel-${key}`"
        :tabindex="activeProfile === key ? 0 : -1"
        class="justify-center rounded-full px-3 py-1 font-medium"
        :class="activeProfile === key
          ? 'bg-primary text-primary-foreground'
          : 'bg-muted text-muted-foreground hover:bg-muted/70'"
        @click="selectProfile(key)"
        @keydown="onTabKeydown($event, key)"
      >
        {{ t(`objektDetail.leisureTourismProfile.${key}`) }}
      </ShadcnButton>
    </div>

    <div
      :id="`leisure-tourism-panel-${activeProfile}`"
      role="tabpanel"
      :aria-labelledby="`leisure-tourism-tab-${activeProfile}`"
    >
      <p v-if="current.label === 'keine_angaben'" class="text-sm text-muted-foreground">
        {{ t('objektDetail.leisureTourismUnavailable') }}
      </p>
      <div v-else class="space-y-3">
        <ShadcnBadge variant="outline" :class="bandClass(current.label)">{{ bandLabel(current.label) }}</ShadcnBadge>
        <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <div v-for="row in criteriaRows" :key="row.key">
            <dt class="text-xs uppercase tracking-wide text-muted-foreground">{{ row.label }}</dt>
            <dd class="flex flex-wrap items-center gap-2 font-medium">
              <span>{{ formatCriterionValue(row) }}</span>
              <ShadcnBadge variant="outline" class="text-xs" :class="bandClass(row.criterion.band)">{{ bandLabel(row.criterion.band) }}</ShadcnBadge>
            </dd>
          </div>
        </dl>
        <p class="text-xs text-muted-foreground">{{ t('objektDetail.leisureTourismDisclaimer') }}</p>
      </div>
    </div>
  </div>
</template>
