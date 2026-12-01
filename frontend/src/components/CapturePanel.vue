<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { Capacitor } from '@capacitor/core'
import AppIcon from './AppIcon.vue'
import BlobImage from './BlobImage.vue'
const props = defineProps({ pages: Array, disabled: Boolean, paused: Boolean, autoCamera: Boolean })
defineEmits(['edit'])
const video = ref(null)
const ready = ref(false)
const pending = ref(false)
let stream,
  generation = 0

function stopCamera() {
  generation++
  stream?.getTracks().forEach((track) => track.stop())
  if (video.value) video.value.srcObject = null
  stream = null
  pending.value = ready.value = false
}
async function startCamera() {
  if (
    !props.autoCamera ||
    !Capacitor.isNativePlatform() ||
    !navigator.mediaDevices?.getUserMedia ||
    document.hidden ||
    props.paused ||
    stream ||
    pending.value
  )
    return
  const token = ++generation
  pending.value = true
  try {
    const camera = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 2560 },
        height: { ideal: 1920 },
      },
    })
    if (token !== generation || !video.value) {
      camera.getTracks().forEach((track) => track.stop())
      return
    }
    stream = camera
    video.value.srcObject = stream
    await video.value.play()
    if (token === generation) ready.value = true
  } catch {
    if (token === generation) stopCamera()
  } finally {
    if (token === generation) pending.value = false
  }
}
function refreshCamera() {
  if (document.hidden || props.paused) stopCamera()
  else void startCamera()
}
watch(() => props.paused, refreshCamera)
onMounted(() => {
  document.addEventListener('visibilitychange', refreshCamera)
  refreshCamera()
})
onUnmounted(() => {
  document.removeEventListener('visibilitychange', refreshCamera)
  stopCamera()
})
function photograph() {
  const view = video.value
  if (!ready.value || !view?.videoWidth) return null
  const canvas = document.createElement('canvas')
  canvas.width = view.videoWidth
  canvas.height = view.videoHeight
  canvas.getContext('2d').drawImage(view, 0, 0)
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        canvas.width = 0
        resolve(blob ? new File([blob], `Lapa-${Date.now()}.jpg`, { type: blob.type }) : null)
      },
      'image/jpeg',
      0.94,
    )
  })
}
defineExpose({ photograph, pending })
</script>

<template>
  <section class="capture-panel" aria-label="Dokumenta fotografēšana">
    <div class="capture-viewfinder">
      <video ref="video" v-show="ready" autoplay playsinline muted aria-hidden="true"></video>
      <div class="capture-frame" aria-hidden="true">
        <i /><i /><i /><i /><AppIcon v-if="!ready" name="file" :size="64" />
      </div>
      <h2>{{ pending ? 'Atver kameru…' : 'Novietojiet visu lapu rāmī' }}</h2>
    </div>
    <p v-if="pages.length" class="capture-count">
      {{ pages.length }} {{ pages.length === 1 ? 'lapa' : 'lapas' }}
    </p>
    <div v-if="pages.length" class="capture-thumbnails" aria-label="Pievienotās lapas">
      <button
        v-for="(page, index) in pages"
        :key="page.id"
        :disabled="disabled"
        :aria-label="`Rediģēt ${index + 1}. lapu`"
        @click="$emit('edit', page, $event.currentTarget, true)"
      >
        <BlobImage :blob="page.thumbnail" alt="" /><span>{{ index + 1 }}</span>
      </button>
    </div>
  </section>
</template>
