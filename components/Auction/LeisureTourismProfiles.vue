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
  <ShadcnTabs v-model="activeProfile" class="gap-4">
    <ShadcnTabsList class="h-auto max-w-full flex-wrap">
      <ShadcnTabsTrigger v-for="key in PROFILE_KEYS" :key="key" :value="key" class="max-md:min-h-11">
        {{ t(`objektDetail.leisureTourismProfile.${key}`) }}
      </ShadcnTabsTrigger>
    </ShadcnTabsList>

    <ShadcnTabsContent :key="activeProfile" :value="activeProfile" class="rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <p v-if="current.label === 'keine_angaben'" class="text-sm text-muted-foreground">
        {{ t('objektDetail.leisureTourismUnavailable') }}
      </p>
      <div v-else class="@container space-y-3">
        <ShadcnBadge variant="outline" :class="bandClass(current.label)">{{ bandLabel(current.label) }}</ShadcnBadge>
        <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm @lg:grid-cols-3">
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
    </ShadcnTabsContent>
  </ShadcnTabs>
</template>
