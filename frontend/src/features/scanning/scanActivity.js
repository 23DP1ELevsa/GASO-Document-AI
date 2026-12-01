import { computed, ref } from 'vue'

export const scanDirty = ref(false)
export const scanBusy = ref(false)
export const draftsChanged = ref(0)
export const hasUnsavedChanges = computed(() => scanDirty.value || scanBusy.value)
