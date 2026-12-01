import { readonly, ref, watch } from 'vue'

const active = ref(null)
const pending = []
let deferred
let timer
let sequence = 0
const durations = { success: 4000, info: 5000, warning: 6500, error: 7500 }

export const notification = readonly(active)

function show(item) {
  clearTimeout(timer)
  active.value = item || null
  if (item && !item.sticky) timer = setTimeout(dismissNotification, durations[item.type], item.id)
}

export function dismissNotification(id = active.value?.id) {
  if (active.value?.id === id) {
    if (pending.length) show(pending.shift())
    else {
      show(deferred)
      deferred = undefined
    }
  } else if (deferred?.id === id) deferred = undefined
  else {
    const index = pending.findIndex((item) => item.id === id)
    if (index >= 0) pending.splice(index, 1)
  }
}

export function notify(type, description, { title, sticky = false, action } = {}) {
  if (!description || !Object.hasOwn(durations, type)) return
  const key = JSON.stringify([type, description])
  if (active.value?.key === key) return active.value.id
  const duplicate = deferred?.key === key ? deferred : pending.find((item) => item.key === key)
  if (duplicate) return duplicate.id
  const item = { id: ++sequence, key, type, description, title, sticky, action }
  if (!active.value?.sticky) show(item)
  else if (sticky) pending.push(item)
  else deferred = item
  return item.id
}

export function clearNotifications() {
  pending.length = 0
  deferred = undefined
  show(null)
}

export function notifyFeedback(messages) {
  for (const [type, source] of Object.entries(messages)) {
    watch(
      source,
      (message) => {
        if (message) notify(type, message)
      },
      { immediate: true },
    )
  }
}
