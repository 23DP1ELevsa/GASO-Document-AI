<script setup>
import {
  computed,
  defineAsyncComponent,
  onMounted,
  onScopeDispose,
  ref,
  shallowRef,
  watch,
} from 'vue'
import AppIcon from './AppIcon.vue'
import { VDialog } from 'vuetify/components/VDialog'
import MobileStepFooter from './MobileStepFooter.vue'
import ExportComplete from './ExportComplete.vue'
import { useBlobUrl } from '../composables/useBlobUrl.js'
import { usePdfDelivery } from '../composables/usePdfDelivery.js'
import { deliveryStatus, isNativePdf } from '../features/pdf/fileDelivery.js'
import { isConfirmationCurrent } from '../features/documents/model.js'
import { createPdfService } from '../features/pdf/pdfService.js'
import { DEFAULT_PDF_OPTIONS, pdfErrorCode } from '../features/pdf/model.js'
import { prepareExport, verifyExport } from '../features/pdf/snapshot.js'
import { resolveOcrInput } from '../features/ocr/input.js'
import { readImageRecord } from '../features/scanning/draftRepository.js'
import { processingJob } from '../features/processing/processor.js'
import { ScanError, errorCode } from '../features/scanning/errors.js'
import { t } from '../locales'
import { notifyFeedback } from '../composables/useNotifications.js'
import { errorMessage } from '../features/apiErrors.js'
import { pdfExportRecord } from '../features/documents/workflow.js'
import {
  pdfDiagnostic,
  pdfDeliveryMetrics,
  pdfDiagnosticFailure,
} from '../features/pdf/diagnostics.js'

const props = defineProps({
  controller: Object,
  documentId: String,
  initialOptions: Object,
  autoPreview: Boolean,
  inline: Boolean,
  workflowState: Object,
})
const emit = defineEmits(['close', 'review', 'select', 'next', 'busy', 'complete'])
const document = computed(() =>
  props.controller.active.value?.documents.find((item) => item.id === props.documentId),
)
const title = computed(() => document.value?.values.document_title || t('pdf.title'))
const confirmed = computed(
  () => document.value && isConfirmationCurrent(props.controller.active.value, document.value),
)
const options = ref({ ...DEFAULT_PDF_OPTIONS, ...props.initialOptions }),
  working = ref(false),
  error = ref('')
const { action, error: deliveryError, reset, run } = usePdfDelivery()
const recording = ref(false)
const downloading = computed(() => Boolean(action.value) || recording.value)
const completed = ref(false),
  downloadedName = ref(''),
  completionMessage = ref(''),
  historyError = ref('')
const preview = ref(false)
const advancedOpen = ref(false)
notifyFeedback({ error, warning: historyError })
const PdfPreview = defineAsyncComponent(() => import('./PdfPreview.vue'))
watch(completed, (value) => emit('complete', value), { flush: 'sync' })
const progress = ref({ phase: 'information', completed: 0, total: 0 })
const result = shallowRef(null),
  blob = shallowRef(null),
  snapshot = shallowRef(null)
const url = useBlobUrl(() => (isNativePdf ? null : blob.value))
const service = createPdfService({
  readImage: (page, { signal }) =>
    resolveOcrInput(page, { readImageRecord, processingJob, signal }),
})
let disposed = false,
  generation = 0
const canGenerate = computed(
  () =>
    !working.value &&
    !downloading.value &&
    document.value?.pageIds.length &&
    (!options.value.includeInformation || confirmed.value),
)
const percentage = computed(() =>
  progress.value.phase === 'saving'
    ? 95
    : progress.value.total
      ? Math.round(10 + (80 * progress.value.completed) / progress.value.total)
      : 0,
)
function clearResult() {
  error.value = ''
  result.value = blob.value = snapshot.value = null
  preview.value = false
  reset()
}
watch(options, clearResult, { deep: true })
watch([working, downloading], () => emit('busy', working.value || downloading.value), {
  flush: 'sync',
})
function message(reason) {
  return reason instanceof ScanError || reason?.name === 'QuotaExceededError'
    ? errorMessage(errorCode(reason), 'scan')
    : errorMessage(pdfErrorCode(reason), 'pdf')
}
async function generate() {
  if (!canGenerate.value) return
  const token = ++generation
  working.value = true
  error.value = ''
  clearResult()
  try {
    const prepared = await prepareExport(props.controller, props.documentId, { ...options.value })
    if (disposed || token !== generation) return
    snapshot.value = prepared
    pdfDiagnostic('scan.prepared', { actual: prepared.revision })
    const generated = await service.generate(prepared, (value) => {
      progress.value = value
    })
    await verifyExport(props.controller, prepared)
    if (disposed || token !== generation) return
    result.value = generated
    blob.value = generated.blob
  } catch (reason) {
    if (!disposed && token === generation) {
      clearResult()
      error.value = message(reason)
    }
  } finally {
    if (!disposed && token === generation) working.value = false
  }
}
async function deliver(kind) {
  if (!result.value && kind === 'save' && canGenerate.value) await generate()
  if (!result.value || downloading.value) return
  error.value = ''
  historyError.value = ''
  const prepared = snapshot.value
  let stale = false
  if (kind === 'save') recording.value = true
  try {
    const outcome = await run(kind, blob.value, prepared.metadata.filename, async () => {
      try {
        await verifyExport(props.controller, prepared)
        if (disposed || snapshot.value !== prepared)
          throw Object.assign(new Error(), { code: 'sourceChanged' })
      } catch (reason) {
        stale = true
        throw reason
      }
    })
    if (kind === 'save') {
      pdfDiagnostic('scan.delivery.return', { ...pdfDeliveryMetrics(outcome), disposed })
    }
    if (stale) {
      error.value = deliveryError.value
      result.value = blob.value = snapshot.value = null
      preview.value = false
      reset()
    }
    if (disposed || !outcome) return
    if (outcome.code === 'noViewer') preview.value = true
    const entry = kind === 'save' && pdfExportRecord(prepared, outcome)
    if (!entry) return
    downloadedName.value = entry.filename
    completionMessage.value = deliveryStatus(outcome.status)
    completed.value = true
    const revision = await props.controller.recordExport(prepared, entry)
    snapshot.value = { ...prepared, revision }
    await verifyExport(props.controller, snapshot.value)
  } catch (reason) {
    pdfDiagnosticFailure('scan.record.failed', reason)
    clearResult()
    historyError.value = 'Dokumenta eksporta statusu neizdevās saglabāt. ' + message(reason)
  } finally {
    if (kind === 'save') recording.value = false
  }
}
function dismissPreview() {
  if (!preview.value) return false
  preview.value = false
  return true
}
defineExpose({ goBack: close })
function close() {
  if (downloading.value) return
  if (dismissPreview()) return
  generation++
  service.cancel()
  clearResult()
  emit('close')
}
onMounted(() => {
  if (props.autoPreview && canGenerate.value) generate()
})
onScopeDispose(() => {
  if (recording.value) pdfDiagnostic('scan.disposed', { ready: Boolean(snapshot.value) })
  disposed = true
  generation++
  service.dispose()
  emit('busy', false)
  emit('complete', false)
})
</script>
<template>
  <component
    :is="inline ? 'section' : VDialog"
    :model-value="true"
    :max-width="430"
    :persistent="!inline"
    :role="inline ? 'dialog' : undefined"
    :aria-label="t('pdf.title')"
    :class="{ 'inline-pdf': inline, 'mobile-pdf-overlay': !inline }"
    @keydown.esc.prevent.stop="close"
  >
    <v-card class="pdf-dialog" :class="{ 'pdf-is-complete': completed }">
      <ExportComplete
        v-if="completed"
        :filename="downloadedName"
        :message="completionMessage"
        :warning="historyError"
        :disabled="downloading"
        @next="emit('next')"
        @back="completed = false"
      />
      <template v-else>
        <header v-if="!inline" class="pdf-heading">
          <h2>{{ t('pdf.title') }}</h2>
          <button class="icon-button" aria-label="Atcelt" @click="close">
            <AppIcon name="close" />
          </button>
        </header>
        <div class="pdf-content">
          <h2>Izvēlieties PDF saturu</h2>
          <div class="pdf-mode-choices" role="radiogroup" aria-label="PDF saturs">
            <label class="pdf-mode-choice" :class="{ selected: options.includeInformation }">
              <input
                v-model="options.includeInformation"
                type="radio"
                :value="true"
                :disabled="working || downloading"
              />
              <AppIcon name="file" :size="24" /><span
                ><strong>PDF ar informāciju</strong
                ><small>Skenējums un pārbaudītie dokumenta dati</small></span
              >
            </label>
            <label class="pdf-mode-choice" :class="{ selected: !options.includeInformation }">
              <input
                v-model="options.includeInformation"
                type="radio"
                :value="false"
                :disabled="working || downloading"
              />
              <AppIcon name="layers" :size="24" /><span
                ><strong>Tikai skenējums</strong><small>Tikai jūsu pievienotās lapas</small></span
              >
            </label>
          </div>
          <p v-if="options.includeInformation && !confirmed" class="ocr-warning" role="status">
            Lai iekļautu informāciju, vispirms pārbaudiet un apstipriniet datus.
          </p>
          <v-btn
            v-if="!confirmed"
            variant="text"
            color="primary"
            :disabled="working || downloading"
            @click="emit('review')"
            >{{ t('workflow.review') }}</v-btn
          >
          <details
            class="pdf-advanced"
            :open="advancedOpen"
            @toggle="advancedOpen = $event.target.open"
          >
            <summary>Papildu iestatījumi</summary>
            <div class="pdf-options">
              <label class="pdf-checkbox"
                ><input
                  v-model="options.includeInformation"
                  type="checkbox"
                  :disabled="working || downloading"
                />{{ t('pdf.includeInformation') }}</label
              >
              <label
                >{{ t('pdf.pageSize')
                }}<select v-model="options.pageSize" :disabled="working || downloading">
                  <option value="a4">A4</option>
                  <option value="letter">Letter</option>
                  <option value="image">Pēc foto</option>
                </select></label
              >
              <label
                >{{ t('pdf.quality')
                }}<select v-model="options.quality" :disabled="working || downloading">
                  <option value="optimized">Standarta</option>
                  <option value="high">Augsta</option>
                </select></label
              >
            </div>
            <p class="small-muted">
              {{ t(options.quality === 'optimized' ? 'pdf.optimizedHint' : 'pdf.qualityHint') }}
            </p>
          </details>
          <div v-if="working" class="pdf-progress" role="status">
            <p>{{ t(`pdf.${progress.phase}`, progress) }}</p>
            <v-progress-linear
              :model-value="percentage"
              color="primary"
              :aria-label="t('pdf.working')"
            />
          </div>
          <p v-if="error || deliveryError" class="scan-error" role="alert">
            {{ error || deliveryError }}
          </p>
          <section
            v-if="result"
            class="pdf-preview"
            data-testid="pdf-preview"
            :aria-label="t('pdf.previewTitle')"
          >
            <div class="pdf-summary" role="status">
              <p>{{ t('pdf.pages', { count: result.pageCount }) }}</p>
              <p>{{ t('pdf.size', { size: (blob.size / 1024 ** 2).toFixed(2) }) }}</p>
              <p>{{ snapshot.metadata.filename }}</p>
              <p>{{ t(result.informationPageCount ? 'pdf.verified' : 'pdf.scansOnly') }}</p>
            </div>
            <p v-if="result.resized" class="ocr-warning">{{ t('pdf.resized') }}</p>
            <v-btn
              variant="text"
              block
              :aria-expanded="preview"
              :disabled="downloading"
              @click="preview = !preview"
            >
              <AppIcon name="expand" :size="18" />{{
                preview ? 'Paslēpt priekšskatījumu' : 'Priekšskatīt PDF'
              }}
            </v-btn>
            <PdfPreview v-if="preview" :blob="blob" />
          </section>
          <button class="text-link pdf-cancel" :disabled="downloading" @click="close">
            Atcelt
          </button>
        </div>
        <MobileStepFooter
          :state="
            workflowState || { step: 4, maximum: 4, complete: [true, true, confirmed, false] }
          "
          :disabled="working || downloading"
          :saving="controller.saving.value"
          :dirty="controller.dirty.value"
          :saved="Boolean(controller.active.value?.revision)"
          :can-save="false"
          @select="emit('select', $event)"
        >
          <v-btn
            v-if="!result"
            variant="text"
            color="primary"
            block
            :disabled="!canGenerate"
            @click="generate"
            ><AppIcon name="expand" :size="18" />{{
              t(controller.dirty.value ? 'pdf.savePreview' : 'pdf.preview')
            }}</v-btn
          >
          <div v-if="result" class="pdf-delivery-secondary">
            <v-btn
              variant="outlined"
              :href="url || undefined"
              :aria-label="isNativePdf ? 'Atvērt PDF' : t('pdf.open')"
              :disabled="downloading"
              @click.prevent="deliver('open')"
              ><AppIcon name="eye" :size="18" />Atvērt PDF</v-btn
            >
            <v-btn variant="outlined" :disabled="downloading" @click="deliver('share')">
              <AppIcon name="share" :size="18" />Kopīgot PDF
            </v-btn>
          </div>
          <v-btn
            v-if="!error || result"
            color="primary"
            block
            size="x-large"
            :disabled="working || downloading || (!result && !canGenerate)"
            :loading="working || downloading"
            @click="deliver('save')"
            ><AppIcon name="download" :size="20" />{{
              isNativePdf ? 'Saglabāt PDF' : t('pdf.download')
            }}</v-btn
          >
        </MobileStepFooter>
      </template>
    </v-card>
  </component>
</template>
