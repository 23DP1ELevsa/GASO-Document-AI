import { Capacitor, registerPlugin } from '@capacitor/core'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { notify } from '../../composables/useNotifications.js'
import { mobileApi } from '../api.js'
import { createUpdateChecker } from './checker.js'

export const updatesEnabled = mobileApi && Capacitor.getPlatform() === 'android'
const native = registerPlugin('AndroidUpdater')
const checker = createUpdateChecker({
  loadLatest: () => native.checkLatest(),
  storage: {
    getItem: (key) => globalThis.localStorage.getItem(key),
    setItem: (key, value) => globalThis.localStorage.setItem(key, value),
  },
})
export const updateCheck = checker.state
export const checkMessages = {
  current: 'Jums ir jaunākā lietotnes versija.',
  available: 'Pieejams atjauninājums.',
  failed: 'Neizdevās pārbaudīt atjauninājumus.',
}

const foreground = ref(false)
const initialized = ref(false)
const selected = shallowRef(null)
const phase = ref('idle')
const received = ref(0)
const feedback = ref('')
const cancelling = ref(false)
const busy = computed(() => phase.value !== 'idle')
const messages = {
  cancelled: 'Lejupielāde atcelta.',
  download_failed:
    'Neizdevās lejupielādēt atjauninājumu. Pārbaudiet interneta savienojumu un mēģiniet vēlreiz.',
  invalid_apk: 'Atjauninājuma failu neizdevās pārbaudīt. Mēģiniet vēlreiz.',
  permission_denied: 'Atļaujiet Android iestatījumos instalēšanu no šī avota un mēģiniet vēlreiz.',
  install_cancelled: 'Atjauninājuma instalēšana atcelta.',
  install_failed: 'Neizdevās instalēt atjauninājumu. Mēģiniet vēlreiz.',
}

let readingVersion
export async function checkForUpdates(manual = false) {
  if (!updatesEnabled) return
  try {
    if (!updateCheck.installed) {
      readingVersion ??= native
        .getVersion()
        .then(checker.setInstalled)
        .finally(() => {
          readingVersion = undefined
        })
      await readingVersion
    }
    const result = await checker.check({ manual })
    if (manual && result?.status === 'failed') notify('error', checkMessages.failed)
  } catch {
    checker.fail()
    if (manual) notify('error', checkMessages.failed)
  }
}

export function openUpdate() {
  if (busy.value || !updateCheck.available) return
  selected.value = updateCheck.available
  feedback.value = ''
}

function later() {
  if (!selected.value || busy.value) return
  checker.defer(selected.value.versionCode)
  selected.value = null
}

function applyInstallState(state) {
  if (state.manifest && !selected.value) selected.value = state.manifest
  phase.value = state.phase
  if (busy.value || !selected.value) return
  cancelling.value = false
  if (state.outcome === 'installed') {
    selected.value = null
    void native
      .getVersion()
      .then(checker.setInstalled)
      .catch(() => {})
  } else if (state.outcome && messages[state.outcome]) {
    feedback.value = messages[state.outcome]
  }
}

async function download() {
  if (busy.value || !selected.value) return
  received.value = 0
  feedback.value = ''
  phase.value = 'downloading'
  try {
    // Subsequent state changes are delivered by the native listener.
    await native.download({ manifest: selected.value })
  } catch (error) {
    applyInstallState({
      phase: 'idle',
      outcome: error.code === 'invalid_apk' ? 'invalid_apk' : 'download_failed',
    })
  }
}

async function cancel() {
  if (cancelling.value) return
  cancelling.value = true
  try {
    await native.cancelDownload()
  } catch {
    cancelling.value = false
  }
}

export function useAndroidUpdates(blocked) {
  const subscriptions = []
  let disposed = false
  if (updatesEnabled) {
    onMounted(async () => {
      async function listen(register) {
        const handle = await register()
        if (disposed) await handle.remove()
        else subscriptions.push(handle)
      }

      try {
        const { App } = await import('@capacitor/app')
        await Promise.all([
          listen(() => native.addListener('installState', applyInstallState)),
          listen(() =>
            native.addListener('downloadProgress', (data) => {
              if (phase.value === 'downloading') received.value = data.received
            }),
          ),
          listen(() =>
            App.addListener('appStateChange', ({ isActive }) => {
              foreground.value = isActive
              if (isActive) void checkForUpdates()
            }),
          ),
        ])
        if (disposed) return
        applyInstallState(await native.getInstallState())
        foreground.value = (await App.getState()).isActive
        initialized.value = true
        void checkForUpdates()
      } catch {
        // A failed bridge initialization does not interrupt the main app.
      }
    })
    onUnmounted(() => {
      disposed = true
      for (const handle of subscriptions) void handle.remove()
    })
  }
  watch(
    () => [
      initialized.value && foreground.value,
      blocked.value,
      phase.value,
      updateCheck.installed,
      updateCheck.available,
      updateCheck.deferredVersion,
    ],
    ([active, isBlocked, stage, installed, available, deferredVersion]) => {
      if (!active) return
      if (stage === 'ready') {
        void native
          .install()
          .catch(() => applyInstallState({ phase: 'idle', outcome: 'install_failed' }))
      } else if (
        !isBlocked &&
        installed &&
        available &&
        available.versionCode !== deferredVersion &&
        !selected.value
      ) {
        openUpdate()
      }
    },
    { flush: 'post' },
  )

  return { selected, phase, busy, received, feedback, cancelling, download, cancel, later }
}
