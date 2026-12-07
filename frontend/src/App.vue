<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from './components/AppIcon.vue'
import AppHeader from './components/AppHeader.vue'
import AppNotification from './components/AppNotification.vue'
import { t } from './locales'
import { useAppearance } from './composables/useAppearance'
import { usePwa } from './composables/usePwa'
import { hasUnsavedChanges } from './features/scanning/scanActivity.js'
import { notify, notifyFeedback } from './composables/useNotifications.js'
import { account } from './features/auth/scope.js'
import { checkingSession } from './features/auth/session.js'
import { updateCheck, useAndroidUpdates } from './features/updates/androidUpdates.js'

const AndroidUpdateDialog = defineAsyncComponent(
  () => import('./components/AndroidUpdateDialog.vue'),
)
const route = useRoute()
const router = useRouter()
const activeView = shallowRef(null)
const updateBlocked = computed(
  () =>
    !route.name ||
    route.meta.guest ||
    checkingSession.value ||
    route.name === 'scan' ||
    activeView.value?.updateBlocked,
)
const { selected, phase, busy, received, feedback, cancelling, download, cancel, later } =
  useAndroidUpdates(updateBlocked)
function closeUpdateOnBack(event) {
  if (!selected.value) return
  event.preventDefault()
  event.stopImmediatePropagation()
  later()
}
const { isDark, setTheme, storageUnavailable } = useAppearance()
const { updateAvailable, offlineError, update } = usePwa()
const offlineWarning = computed(() => (offlineError.value ? t('pwa.error') : ''))
notifyFeedback({ warning: offlineWarning })
watch(
  storageUnavailable,
  (unavailable) => {
    if (unavailable) notify('warning', t('app.storageWarning'), { sticky: true })
  },
  { immediate: true },
)
const protectChanges = (event) => {
  if (hasUnsavedChanges.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
const updateSafely = () => {
  if (!hasUnsavedChanges.value || window.confirm(t('scan.confirmDiscard'))) update()
}
const online = ref(navigator.onLine)
const connectionChanged = () => {
  online.value = navigator.onLine
}
const focusMain = () => document.getElementById('main-content')?.focus()
watch(
  () => account.value?.id,
  (id, previous) => {
    if (id)
      void import('./features/storage/sync.js').then(({ startStorage }) => {
        if (account.value?.id === id) startStorage()
      })
    else if (previous && !navigator.onLine) router.replace({ name: 'login' })
  },
  { immediate: true },
)
onMounted(() => {
  window.addEventListener('online', connectionChanged)
  window.addEventListener('offline', connectionChanged)
  window.addEventListener('beforeunload', protectChanges)
  window.addEventListener('gaso:back', closeUpdateOnBack, true)
})
onUnmounted(() => {
  window.removeEventListener('online', connectionChanged)
  window.removeEventListener('offline', connectionChanged)
  window.removeEventListener('beforeunload', protectChanges)
  window.removeEventListener('gaso:back', closeUpdateOnBack, true)
})
const navigation = [
  { name: 'home', icon: 'home' },
  { name: 'documents', icon: 'documents' },
  { name: 'profile', icon: 'profile' },
]
const isScanning = computed(() => route.name === 'scan')
const showNavigation = computed(() => navigation.some((item) => item.name === route.name))
const showBack = computed(() =>
  ['scan', 'document', 'settings', 'collections', 'profile-password'].includes(route.name),
)
function goBack() {
  if (activeView.value?.goBack) return activeView.value.goBack()
  if (router.options.history.state.back) return router.back()
  return router.replace({ name: 'home' })
}
</script>

<template>
  <v-app>
    <a href="#main-content" class="skip-link" @click.prevent="focusMain">{{ t('app.skip') }}</a>
    <div class="workspace" :class="{ 'scan-shell': isScanning, 'auth-shell': route.meta.guest }">
      <AppHeader
        :back="showBack"
        :back-disabled="activeView?.backDisabled"
        :offline="!online"
        @back="goBack"
      >
        <template v-if="!isScanning">
          <RouterLink
            v-if="account && route.name !== 'settings'"
            :to="{ name: 'settings' }"
            class="icon-button"
            :aria-label="t('nav.settings')"
            ><AppIcon name="settings" size="var(--icon-size)"
          /></RouterLink>
          <button
            v-if="!account || route.name === 'settings'"
            type="button"
            class="icon-button theme-toggle"
            :aria-label="t(isDark ? 'settings.light' : 'settings.dark')"
            @click="setTheme(isDark ? 'light' : 'dark')"
          >
            <AppIcon :name="isDark ? 'sun' : 'moon'" size="var(--icon-size)" />
          </button>
        </template>
      </AppHeader>
      <AppNotification />
      <v-main id="main-content" class="main-content" tabindex="-1">
        <div v-if="updateAvailable" class="update-banner" role="status">
          <span>{{ t('pwa.update') }}</span
          ><v-btn size="small" color="primary" @click="updateSafely">{{ t('pwa.reload') }}</v-btn>
        </div>
        <div v-if="checkingSession" class="account-loading" role="status">
          <v-progress-circular indeterminate size="26" color="primary" />
          <span>Pārbauda sesiju…</span>
        </div>
        <RouterView v-else-if="account || route.meta.guest" v-slot="{ Component }">
          <component
            :is="Component"
            :key="route.meta.guest ? route.name : 'workspace'"
            ref="activeView"
          />
        </RouterView>
      </v-main>
      <nav v-if="account && showNavigation" class="bottom-nav" :aria-label="t('app.navigation')">
        <RouterLink v-for="item in navigation" :key="item.name" :to="{ name: item.name }">
          <span class="bottom-icon"><AppIcon :name="item.icon" size="var(--icon-nav)" /></span>
          <span>{{ t(`nav.${item.name}`) }}</span>
        </RouterLink>
      </nav>
      <div id="app-footer"></div>
    </div>
    <AndroidUpdateDialog
      v-if="selected"
      :installed="updateCheck.installed"
      :release="selected"
      :phase="phase"
      :busy="busy"
      :received="received"
      :feedback="feedback"
      :cancelling="cancelling"
      @later="later"
      @download="download"
      @cancel="cancel"
    />
  </v-app>
</template>

<style scoped>
.account-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding-block: 3rem;
}

.auth-shell {
  --gutter: clamp(16px, 5.2vw, 24px);
  --shell-width: 430px;
  --touch-size: 48px;
  height: auto;
  min-height: 100dvh;
}
.auth-shell > .main-content {
  flex: 1 0 auto;
  overflow: visible;
  padding-top: 0;
  padding-bottom: calc(var(--space-24) + var(--safe-bottom));
}
.auth-shell :deep(.app-header) {
  position: static;
  min-height: calc(76px + var(--safe-top));
  gap: var(--space-12);
  padding-block: calc(var(--space-8) + var(--safe-top)) var(--space-8);
  background: rgb(var(--v-theme-background));
}
.auth-shell :deep(.app-header-leading) {
  display: none;
}
.auth-shell :deep(.app-header-brand) {
  gap: var(--space-12);
  font-size: 1rem;
}
.auth-shell :deep(.brand-mark) {
  width: 44px;
  height: 44px;
  border-radius: 14px;
}
.auth-shell :deep(.app-header-actions) {
  margin-right: 0;
}
.auth-shell .theme-toggle {
  border: 1px solid var(--border);
  border-radius: 16px;
  background: rgb(var(--v-theme-surface));
  color: var(--accent-text);
}
.auth-shell .theme-toggle:hover {
  background: var(--blue-soft);
}
</style>
