import { shallowRef } from 'vue'
import { syncKey } from './queue.js'

export const syncEntries = shallowRef([])
const labels = {
  local: 'Saglabāts ierīcē',
  pending: 'Gaida sinhronizāciju',
  syncing: 'Sinhronizē…',
  synced: 'Sinhronizēts',
  error: 'Sinhronizācijas kļūda',
  conflict: 'Atšķirīgas versijas',
}
export function storageLabel(kind, id) {
  return labels[
    syncEntries.value.find((entry) => entry.id === syncKey(kind, id))?.status || 'local'
  ]
}
