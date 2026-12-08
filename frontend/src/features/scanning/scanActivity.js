import { computed, ref } from 'vue'
import { accountKey } from '../auth/scope.js'

export const scanDirty = ref(false)
export const scanBusy = ref(false)
export const draftsChanged = ref(0)
export const hasUnsavedChanges = computed(() => scanDirty.value || scanBusy.value)

export function announceDraftsChanged() {
  draftsChanged.value++
  try {
    if (typeof BroadcastChannel === 'function') {
      const key = accountKey('gaso-drafts')
      if (!key) return
      const channel = new BroadcastChannel(key)
      channel.postMessage('changed')
      channel.close()
    }
  } catch {
    /* Optional cross-tab notifications must not turn a committed save into an error. */
  }
}
