<script setup>
import { nextTick, onScopeDispose, ref, watch } from 'vue'
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import AppIcon from './AppIcon.vue'

GlobalWorkerOptions.workerSrc = workerUrl
const props = defineProps({ blob: { type: Blob, required: true } })
const canvas = ref(null)
const page = ref(1)
const count = ref(0)
const loading = ref(true)
const error = ref(false)
let documentTask, renderTask, pdf

async function show() {
  loading.value = true
  error.value = false
  const source = documentTask
  try {
    const sheet = await pdf.getPage(page.value)
    if (source !== documentTask) return
    await nextTick()
    if (source !== documentTask || !canvas.value) return
    const original = sheet.getViewport({ scale: 1 })
    const viewport = sheet.getViewport({
      scale: Math.min(1200 / original.width, 1600 / original.height),
    })
    canvas.value.width = Math.ceil(viewport.width)
    canvas.value.height = Math.ceil(viewport.height)
    renderTask = sheet.render({ canvas: canvas.value, viewport })
    await renderTask.promise
    if (source === documentTask) sheet.cleanup()
  } catch {
    if (source === documentTask) error.value = true
  } finally {
    if (source === documentTask) loading.value = false
  }
}

watch(
  () => props.blob,
  async (blob, _, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
      renderTask?.cancel()
      void documentTask?.destroy().catch(() => {})
      documentTask = renderTask = pdf = null
    })
    count.value = 0
    page.value = 1
    loading.value = true
    error.value = false
    try {
      const data = await blob.arrayBuffer()
      if (!active) return
      documentTask = getDocument({ data, isEvalSupported: false, stopAtErrors: true })
      const loaded = await documentTask.promise
      if (!active) return
      pdf = loaded
      count.value = loaded.numPages
      await show()
    } catch {
      if (active) {
        error.value = true
        loading.value = false
      }
    }
  },
  { immediate: true },
)
function move(direction) {
  const next = page.value + direction
  if (loading.value || next < 1 || next > count.value) return
  page.value = next
  void show()
}
onScopeDispose(() => {
  if (canvas.value) canvas.value.width = 0
})
</script>

<template>
  <div class="rendered-pdf">
    <p v-if="loading" role="status">Atver PDF priekšskatījumu…</p>
    <p v-if="error" class="scan-error" role="alert">Neizdevās parādīt PDF priekšskatījumu.</p>
    <canvas v-show="!loading && !error" ref="canvas" :aria-label="`PDF lapa ${page} no ${count}`" />
    <div v-if="count > 1" class="pdf-pager">
      <button
        class="icon-button"
        aria-label="Iepriekšējā PDF lapa"
        :disabled="loading || page === 1"
        @click="move(-1)"
      >
        <AppIcon name="back" />
      </button>
      <span>{{ page }} / {{ count }}</span>
      <button
        class="icon-button"
        aria-label="Nākamā PDF lapa"
        :disabled="loading || page === count"
        @click="move(1)"
      >
        <AppIcon name="arrow" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.rendered-pdf {
  min-width: 0;
}
.rendered-pdf canvas {
  display: block;
  width: 100%;
  height: auto;
  background: white;
}
.pdf-pager {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 12px;
}
</style>
