<script setup>
import { defineAsyncComponent, h, ref, watch } from 'vue'
import { useBlobUrl } from '../composables/useBlobUrl.js'
import { usePdfDelivery } from '../composables/usePdfDelivery.js'
import { isNativePdf } from '../features/pdf/fileDelivery.js'
import { errorMessage } from '../features/apiErrors.js'
import { notifyFeedback } from '../composables/useNotifications.js'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  blob: Blob,
  filename: String,
  verify: Function,
  exportSource: Object,
  modal: Boolean,
})
const emit = defineEmits(['busy', 'recorded'])
const PdfPreview = defineAsyncComponent({
  loader: () => import('./PdfPreview.vue'),
  errorComponent: () => h('p', { role: 'alert' }, 'PDF priekšskatījums nav pieejams.'),
})
const url = useBlobUrl(() => (isNativePdf ? null : props.blob))
const preview = ref(false)
const { action, error, feedback, run } = usePdfDelivery()
const historyError = ref('')
notifyFeedback({ warning: historyError })
watch(action, (value) => emit('busy', Boolean(value)), { flush: 'sync' })
async function deliver(kind) {
  if (action.value) return
  historyError.value = ''
  const result = await run(kind, props.blob, props.filename, props.verify, props.exportSource)
  if (result?.code === 'noViewer') preview.value = true
  if (result?.recorded) emit('recorded', result.recorded)
  if (result?.historyError) {
    historyError.value = errorMessage(
      result.historyError,
      'storage',
      'Dokumenta eksporta statusu neizdevās saglabāt.',
    )
  }
}
function dismissPreview() {
  if (!preview.value) return false
  preview.value = false
  return true
}
defineExpose({ dismissPreview })
</script>

<template>
  <section class="pdf-file-actions" aria-label="PDF darbības">
    <v-btn
      variant="text"
      block
      :disabled="!!action"
      :aria-expanded="preview"
      @click="preview = !preview"
    >
      <AppIcon name="expand" :size="18" />{{
        preview ? 'Paslēpt priekšskatījumu' : 'Priekšskatīt PDF'
      }}
    </v-btn>
    <PdfPreview v-if="preview" :blob="blob" />
    <p v-if="error || historyError" class="scan-error" role="alert">{{ error || historyError }}</p>
    <p v-if="modal && feedback" role="status">{{ feedback }}</p>
    <div class="pdf-delivery-secondary">
      <v-btn variant="outlined" :disabled="!!action" @click="deliver('open')"
        ><AppIcon name="eye" :size="18" />Atvērt PDF</v-btn
      >
      <v-btn variant="outlined" :disabled="!!action" @click="deliver('share')"
        ><AppIcon name="share" :size="18" />Kopīgot PDF</v-btn
      >
    </div>
    <v-btn
      v-if="isNativePdf"
      color="primary"
      block
      :disabled="!!action"
      :loading="action === 'save'"
      @click="deliver('save')"
    >
      <AppIcon name="download" :size="18" />Saglabāt PDF
    </v-btn>
    <v-btn
      v-else
      :href="url"
      :download="filename"
      color="primary"
      block
      :disabled="!!action"
      @click.prevent="deliver('save')"
    >
      <AppIcon name="download" :size="18" />Lejupielādēt PDF
    </v-btn>
  </section>
</template>
