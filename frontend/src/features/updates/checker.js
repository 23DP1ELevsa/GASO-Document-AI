import { reactive, readonly } from 'vue'

export const automaticInterval = 6 * 60 * 60 * 1000
const storageKey = 'gaso.android-updates'

export function createUpdateChecker({ loadLatest, storage, now = Date.now }) {
  let saved
  try {
    saved = JSON.parse(storage?.getItem(storageKey))
  } catch {
    // Checks also work if web storage is unavailable.
  }
  const state = reactive({
    installed: null,
    available: saved?.available ?? null,
    lastAttempt: saved?.lastAttempt ?? null,
    lastResult: saved?.lastResult ?? null,
    deferredVersion: saved?.deferredVersion ?? null,
    checking: false,
  })
  let pending

  function persist() {
    const { available, lastAttempt, lastResult, deferredVersion } = state
    try {
      storage?.setItem(
        storageKey,
        JSON.stringify({ available, lastAttempt, lastResult, deferredVersion }),
      )
    } catch {
      // The current session still enforces the interval and deferral.
    }
  }

  function setInstalled(installed) {
    state.installed = installed
    if (state.available?.versionCode <= installed.versionCode) {
      state.available = null
      state.lastResult = { status: 'current', at: state.lastResult?.at ?? now() }
      persist()
    }
  }

  function defer(versionCode) {
    state.deferredVersion = versionCode
    persist()
  }

  function record(status) {
    state.lastResult = { status, at: now() }
    persist()
    return state.lastResult
  }

  function check({ manual = false } = {}) {
    if (pending) return pending
    if (!state.installed) return Promise.resolve(null)
    const age = now() - state.lastAttempt
    if (!manual && state.lastAttempt !== null && age >= 0 && age < automaticInterval) {
      return Promise.resolve(state.lastResult)
    }

    state.checking = true
    state.lastAttempt = now()
    persist()
    pending = Promise.resolve()
      .then(loadLatest)
      .then(({ manifest }) => {
        state.available = manifest?.versionCode > state.installed.versionCode ? manifest : null
        return state.available ? 'available' : 'current'
      })
      .catch(() => 'failed')
      .then(record)
      .finally(() => {
        pending = undefined
        state.checking = false
      })
    return pending
  }

  return { state: readonly(state), setInstalled, check, defer, fail: () => record('failed') }
}
