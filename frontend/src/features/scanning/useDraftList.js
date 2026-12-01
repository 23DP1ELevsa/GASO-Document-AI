import { ref, shallowRef, watch, onScopeDispose } from 'vue'
import { listDrafts, loadDraft } from './draftRepository'
import { draftsChanged } from './scanActivity.js'
import { errorCode } from './errors'
import { storageEvents } from '../storage/queue.js'
import { accountKey } from '../auth/scope.js'

export function useDraftList() {
  const drafts = shallowRef([]),
    loading = ref(false),
    error = ref('')
  let generation = 0
  async function refresh() {
    const current = ++generation
    loading.value = true
    error.value = ''
    try {
      const metadata = await listDrafts()
      const result = await Promise.all(metadata.map((draft) => loadDraft(draft.id)))
      if (current === generation) drafts.value = result
    } catch (reason) {
      if (current === generation) error.value = errorCode(reason)
    } finally {
      if (current === generation) loading.value = false
    }
  }
  watch(draftsChanged, refresh, { immediate: true })
  let channel = null
  try {
    const key = accountKey('gaso-drafts')
    if (key && typeof BroadcastChannel === 'function') channel = new BroadcastChannel(key)
  } catch {
    /* Local refresh and navigation still work if cross-tab messaging is blocked. */
  }
  if (channel) channel.onmessage = refresh
  storageEvents.addEventListener('restored', refresh)
  onScopeDispose(() => {
    generation++
    channel?.close()
    storageEvents.removeEventListener('restored', refresh)
  })
  return { drafts, loading, error, refresh }
}
