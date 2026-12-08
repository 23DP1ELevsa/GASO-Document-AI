<script setup>
import { VDialog } from 'vuetify/components/VDialog'
import { ref, shallowRef, onMounted, onUnmounted } from 'vue'
import PdfFileActions from './PdfFileActions.vue'
import { notifyFeedback } from '../composables/useNotifications.js'
import { errorMessage } from '../features/apiErrors.js'
import { createPdfService } from '../features/pdf/pdfService.js'
import { createExportSnapshot } from '../features/pdf/model.js'
import { readImageRecord, loadDraft } from '../features/scanning/draftRepository.js'
import { resolveDocumentImage } from '../features/processing/imageSource.js'
import { processingJob } from '../features/processing/processor.js'
import { useScanSession } from '../features/scanning/useScanSession.js'
import { loadCollection, saveCollectionExports } from '../features/documents/collections.js'
import { pdfExportRecord } from '../features/documents/workflow.js'
const props = defineProps({
  session: Object,
  documentId: String,
  collection: Object,
  confirmed: Boolean,
})
const emit = defineEmits(['close', 'recorded'])
const scanner = useScanSession()
const busy = ref(false),
  error = ref(''),
  blob = shallowRef(null),
  prepared = shallowRef(null),
  filename = ref('Dokuments.pdf'),
  scansOnly = ref(!props.confirmed),
  progress = ref('')
let disposed = false
const service = createPdfService({
  readImage: async (page) =>
    resolveDocumentImage(page, {
      readImageRecord: () => readImageRecord(page.imageRecordId || page.id),
      processingJob,
    }),
})
const actions = ref(null)
notifyFeedback({ error })
const delivering = ref(false)
function goBack() {
  if (!delivering.value && !actions.value?.dismissPreview()) emit('close')
}
defineExpose({ goBack })
async function checkSource() {
  const collection = props.collection
  const { revision } = collection
    ? await loadCollection(collection.id)
    : await loadDraft(props.session.id)
  if (revision !== (collection || props.session).revision)
    throw Object.assign(new Error(), { code: 'sourceChanged' })
}
async function recordSave(outcome) {
  const snapshot = prepared.value
  if (!snapshot) return
  const entry = pdfExportRecord(snapshot, outcome)
  if (!entry) return
  const revision = props.collection
    ? (await saveCollectionExports(props.collection.id, snapshot.revision, [entry])).revision
    : await scanner.recordExport(snapshot, entry)
  prepared.value = { ...snapshot, revision }
  emit('recorded', revision)
}
async function generate() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  blob.value = prepared.value = null
  try {
    await checkSource()
    const snapshot = createExportSnapshot(props.session, props.documentId, {
      includeInformation: !scansOnly.value,
      quality: 'high',
    })
    snapshot.pages = snapshot.pages.map((page) => ({
      ...page,
      imageRecordId: props.session.pages.find((item) => item.id === page.id)?.imageRecordId,
    }))
    const result = await service.generate(snapshot, (item) => {
      progress.value = 'Sagatavo PDF · ' + item.completed + ' no ' + item.total + ' lapām'
    })
    await checkSource()
    if (disposed) return
    prepared.value = { ...snapshot, revision: props.collection?.revision ?? snapshot.revision }
    filename.value = snapshot.metadata.filename
    blob.value = result.blob
  } catch (reason) {
    if (!disposed) error.value = errorMessage(reason, 'pdf')
  } finally {
    busy.value = false
  }
}
onMounted(generate)
onUnmounted(() => {
  disposed = true
  service.dispose()
  blob.value = prepared.value = null
})
</script>
<template>
  <v-dialog
    :model-value="true"
    class="mobile-pdf-overlay"
    :persistent="delivering"
    aria-label="PDF eksports"
    @update:model-value="!$event && goBack()"
  >
    <v-card class="saved-pdf-dialog"
      ><header>
        <h2>PDF eksports</h2>
        <v-btn variant="text" aria-label="Aizvērt PDF" :disabled="delivering" @click="goBack"
          >Aizvērt</v-btn
        >
      </header>
      <label
        ><input
          v-model="scansOnly"
          type="checkbox"
          :disabled="busy || delivering || !confirmed"
          @change="generate"
        />
        Tikai skenētās lapas</label
      >
      <div v-if="busy" class="pdf-progress" role="status">
        <p>{{ progress || 'Sagatavo PDF…' }}</p>
        <v-progress-linear indeterminate color="primary" /><v-btn
          variant="text"
          @click="service.cancel()"
          >Atcelt izveidi</v-btn
        >
      </div>
      <p v-if="error" class="scan-error" role="alert">{{ error }}</p>
      <PdfFileActions
        v-if="blob"
        modal
        ref="actions"
        :blob="blob"
        :filename="filename"
        :verify="checkSource"
        :record-save="recordSave"
        @busy="delivering = $event"
      />
      <v-btn v-if="error" variant="tonal" :disabled="busy" @click="generate">Mēģināt vēlreiz</v-btn>
    </v-card>
  </v-dialog>
</template>
<style>
.saved-pdf-dialog {
  padding: 20px;
  gap: 18px;
  border-radius: 24px !important;
}
.saved-pdf-dialog header {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-8);
  align-items: center;
  justify-content: space-between;
}
.saved-pdf-dialog > label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 48px;
}
</style>
