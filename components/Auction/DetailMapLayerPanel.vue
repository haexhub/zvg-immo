<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { DETAIL_MAP_TOPICS, type DetailMapLayerRow, type DetailMapTopic } from '~/lib/detail-map-layers'

// Switches and legend of the detail map in one list: every symbol is explained
// in the row that turns it on. Stands beside the map, on small screens in a sheet.
const props = defineProps<{
  rows: DetailMapLayerRow[]
  visitorBreaks: number[]
}>()

const emit = defineEmits<{
  change: [id: string, visible: boolean]
  hover: [target: { id: string, kind?: string } | null]
}>()

// Owned by the map: the sheet unmounts this panel whenever it closes.
const openTopics = defineModel<Record<DetailMapTopic, boolean>>('openTopics', { required: true })

const { t } = useI18n()
const baseId = useId()

const topics = computed(() => DETAIL_MAP_TOPICS
  .map((topic) => ({ topic, rows: props.rows.filter((row) => row.topic === topic) }))
  .filter((group) => group.rows.length > 0))

function activeCount(rows: DetailMapLayerRow[]): number {
  return rows.filter((row) => row.visible).length
}
</script>

<template>
  <div class="divide-y text-sm" role="group" :aria-label="t('map.layers')">
    <ShadcnCollapsible v-for="group in topics" :key="group.topic" :open="openTopics[group.topic]" @update:open="(value: boolean) => openTopics = { ...openTopics, [group.topic]: value }">
      <ShadcnCollapsibleTrigger class="flex w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:bg-hover">
        <span class="flex-1">{{ t(`map.topic.${group.topic}`) }}</span>
        <span v-if="!openTopics[group.topic] && activeCount(group.rows)" class="tabular-nums">{{ activeCount(group.rows) }}</span>
        <ChevronDown class="size-4 transition-transform" :class="{ 'rotate-180': openTopics[group.topic] }" />
      </ShadcnCollapsibleTrigger>
      <ShadcnCollapsibleContent>
        <ul class="pb-2">
          <li
            v-for="row in group.rows"
            :key="row.id"
            class="px-4 py-1.5 text-sm leading-snug hover:bg-hover"
            @mouseenter="emit('hover', { id: row.id })"
            @mouseleave="emit('hover', null)"
          >
            <div class="flex items-center gap-2">
              <img v-if="row.icon" :src="row.icon" alt="" class="-mx-0.5 size-6 shrink-0">
              <span v-else-if="row.color" class="mx-1 size-3.5 shrink-0 rounded-sm" :style="{ backgroundColor: row.color }" />
              <span v-else class="mx-1 w-3.5 shrink-0" />
              <label :for="`${baseId}-${row.id}`" class="min-w-0 flex-1 cursor-pointer">
                {{ row.label }}
                <span v-if="row.count != null" class="text-xs tabular-nums text-muted-foreground">{{ row.count }}</span>
                <span v-if="row.note" class="block text-xs text-muted-foreground">{{ row.note }}</span>
              </label>
              <ShadcnSwitch
                :id="`${baseId}-${row.id}`"
                :model-value="row.visible"
                class="origin-right scale-75"
                @update:model-value="(value: boolean) => emit('change', row.id, value)"
              />
            </div>
            <ul v-if="row.visible && row.kinds" class="mt-1 ml-7 flex flex-wrap gap-x-2">
              <li
                v-for="kind in row.kinds"
                :key="kind.kind"
                class="flex items-center gap-0.5 text-xs leading-snug text-muted-foreground"
                @mouseenter="emit('hover', { id: row.id, kind: kind.kind })"
                @mouseleave="emit('hover', { id: row.id })"
              >
                <img :src="kind.icon" alt="" class="size-5 shrink-0"> {{ kind.label }}
              </li>
            </ul>
            <div v-if="row.visible && row.id === 'tourism:visitors'" class="mt-1.5 text-xs">
              <AuctionTourismVisitorScale :breaks="visitorBreaks" />
              <p class="mt-1 text-xs text-muted-foreground">{{ t('map.tourismVisitorAttribution') }}</p>
            </div>
          </li>
        </ul>
        <p v-if="group.topic === 'tourism'" class="px-4 pb-3 text-xs text-muted-foreground">{{ t('map.tourismOneAtATime') }}</p>
      </ShadcnCollapsibleContent>
    </ShadcnCollapsible>
    <p v-if="rows.some((row) => row.count != null)" class="px-4 py-3 text-xs text-muted-foreground">{{ t('map.countHint') }}</p>
  </div>
</template>
