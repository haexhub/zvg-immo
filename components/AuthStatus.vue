<script setup lang="ts">
const { user, signOut } = useAuth()
const route = useRoute()

function redirectQuery(): string {
  return `?redirect=${encodeURIComponent(route.fullPath)}`
}
</script>

<template>
  <div class="flex items-center gap-2 text-sm">
    <LocaleSwitcher />
    <CurrencySwitcher />
    <ThemeSwitcher />
    <template v-if="user">
      <span class="text-muted-foreground truncate max-w-40" :title="user.email">{{ user.email }}</span>
      <ShadcnButton as-child variant="outline">
        <NuxtLink to="/account">
          {{ $t('authStatus.myAccount') }}
        </NuxtLink>
      </ShadcnButton>
      <ShadcnButton type="button" variant="outline" @click="signOut()">
        {{ $t('authStatus.logout') }}
      </ShadcnButton>
    </template>
    <template v-else>
      <ShadcnButton as-child variant="outline">
        <NuxtLink :to="`/login${redirectQuery()}`">
          {{ $t('authStatus.login') }}
        </NuxtLink>
      </ShadcnButton>
      <ShadcnButton as-child>
        <NuxtLink :to="`/signup${redirectQuery()}`">
          {{ $t('authStatus.signup') }}
        </NuxtLink>
      </ShadcnButton>
    </template>
  </div>
</template>
