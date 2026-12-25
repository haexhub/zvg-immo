<script setup lang="ts">
definePageMeta({ layout: 'settings' })

const VIEWS = ['usage', 'access', 'limits'] as const
type View = typeof VIEWS[number]

const route = useRoute()
const router = useRouter()
const view = computed<View>({
  get: () => VIEWS.find((item) => item === route.query.view) ?? 'usage',
  set: (value) => { void router.push({ query: { view: value } }) },
})
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-bold">{{ $t('settings.nav.ai') }}</h1>
    <!-- Views stay mounted so switching between them keeps unsaved profiles. -->
    <Tabs v-model="view" :unmount-on-hide="false" class="gap-6">
      <TabsList>
        <TabsTrigger v-for="item in VIEWS" :key="item" :value="item">{{ $t(`settings.ai.${item}`) }}</TabsTrigger>
      </TabsList>
      <TabsContent value="usage"><SettingsLlmAssignmentsCard /></TabsContent>
      <TabsContent value="access"><SettingsLlmProfilesCard /></TabsContent>
      <TabsContent value="limits" class="space-y-6">
        <SettingsLlmBudgetCard />
        <SettingsLlmConfigCard />
      </TabsContent>
    </Tabs>
  </div>
</template>
