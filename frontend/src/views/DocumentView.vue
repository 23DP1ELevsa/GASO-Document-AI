<script setup>
import { computed, defineAsyncComponent, ref, shallowRef, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { loadDraft, listDrafts } from '../features/scanning/draftRepository.js'
import { listCollections, loadCollection } from '../features/documents/collections.js'
import { isConfirmationCurrent, documentPages } from '../features/documents/model.js'
import { documentTitle } from '../features/documents/presentation.js'
import { useScanSession } from '../features/scanning/useScanSession.js'
import DocumentInformation from '../components/DocumentInformation.vue'
import ImagePreviewDialog from '../components/ImagePreviewDialog.vue'
import BlobImage from '../components/BlobImage.vue'
import AddToCollection from '../components/AddToCollection.vue'
import AppIcon from '../components/AppIcon.vue'
import PageHeading from '../components/PageHeading.vue'
import { t } from '../locales'
import { storageLabel } from '../features/storage/storageStatus.js'
import { notifyFeedback } from '../composables/useNotifications.js'
import { errorMessage } from '../features/apiErrors.js'
const SavedDocumentPdf = defineAsyncComponent(() => import('../components/SavedDocumentPdf.vue'))
const route = useRoute(),
  router = useRouter(),
  scanner = useScanSession()
const saved = shallowRef(null),
  item = shallowRef(null),
  collectionSource = shallowRef(null),
  loading = ref(true),
  error = ref(''),
  pdf = ref(false),
  pdfDialog = ref(null),
  preview = shallowRef(null),
  trigger = shallowRef(null),
  editable = ref(false),
  openingEditor = ref(false),
  collectionDialog = ref(null),
  memberships = ref([]),
  collectionName = ref('')
notifyFeedback({ error })
let generation = 0
const frozen = computed(() => Boolean(route.query.collection))
const pages = computed(() =>
  saved.value && item.value ? documentPages(saved.value, item.value) : [],
)
const confirmed = computed(
  () => saved.value && item.value && isConfirmationCurrent(saved.value, item.value),
)
const controller = { active: saved, dirty: ref(false), busy: ref(false) }
async function load() {
  const current = ++generation
  loading.value = true
  error.value = ''
  pdf.value = false
  preview.value = null
  try {
    let session, document, collection
    if (frozen.value) {
      collection = await loadCollection(route.query.collection)
      document = collection.documents.find((entry) => entry.id === route.params.id)
      if (!document) throw new Error('Dokuments nav atrasts komplektā.')
      session = {
        id: document.sessionId,
        revision: 1,
        pages: document.pages,
        documents: [document],
      }
      collectionName.value = collection.name
    } else {
      session = await loadDraft(route.query.draft)
      document = session.documents.find((entry) => entry.id === route.params.id)
      if (!document) throw new Error('Dokuments nav atrasts.')
    }
    const [drafts, sets] = await Promise.all([
      frozen.value ? listDrafts() : [session],
      listCollections(),
    ])
    const source = drafts.find((draft) => draft.id === document.sessionId)
    const canEdit = Boolean(
      source?.documents.some((entry) => entry.id === (document.originalDocumentId || document.id)),
    )
    const contents = await Promise.all(sets.map((set) => loadCollection(set.id)))
    const links = sets.filter((_, index) =>
      contents[index].documents.some(
        (entry) =>
          entry.sessionId === document.sessionId &&
          (entry.originalDocumentId || entry.id) === (document.originalDocumentId || document.id),
      ),
    )
    if (current !== generation) return
    saved.value = session
    item.value = document
    collectionSource.value = collection
      ? { id: collection.id, revision: collection.revision }
      : null
    editable.value = canEdit
    memberships.value = links
  } catch (reason) {
    if (current === generation)
      error.value = errorMessage(reason, 'storage', 'Dokumentu neizdevās atvērt.')
  } finally {
    if (current === generation) loading.value = false
  }
}
function recordPdfRevision(revision) {
  if (collectionSource.value) collectionSource.value = { ...collectionSource.value, revision }
  else saved.value = { ...saved.value, revision }
}
function goBack() {
  const { back } = router.options.history.state
  if (typeof back === 'string' && !back.startsWith('/document/')) return router.back()
  return router.replace(
    frozen.value
      ? { name: 'collections', query: { collection: route.query.collection } }
      : route.query.from === 'scan'
        ? { name: 'scan', query: { draft: route.query.draft } }
        : { name: 'documents' },
  )
}
const updateBlocked = computed(
  () => pdf.value || preview.value || openingEditor.value || collectionDialog.value?.updateBlocked,
)
defineExpose({ goBack, updateBlocked })
async function edit() {
  if (openingEditor.value) return
  openingEditor.value = true
  try {
    if (scanner.dirty.value) await scanner.save()
    await scanner.open(item.value.sessionId)
    const id = item.value.originalDocumentId || item.value.id
    if (!scanner.active.value.documents.some((entry) => entry.id === id))
      throw new Error('Sākotnējais dokuments vairs nav pieejams.')
    scanner.setWorkflow({ step: 3, documentId: id })
    await scanner.save()
    await router.push({ name: 'scan', query: { draft: item.value.sessionId } })
  } catch (reason) {
    error.value = errorMessage(reason, 'storage', 'Neizdevās atvērt rediģēšanu.')
  } finally {
    openingEditor.value = false
  }
}
function show(page, event) {
  trigger.value = event.currentTarget
  preview.value = page
}
watch(() => route.fullPath, load, { immediate: true })
function deviceBack(event) {
  event.preventDefault()
  if (preview.value) preview.value = null
  else if (pdf.value) pdfDialog.value?.goBack()
  else goBack()
}
onMounted(() => window.addEventListener('gaso:back', deviceBack))
onUnmounted(() => {
  generation++
  window.removeEventListener('gaso:back', deviceBack)
})
</script>
<template>
  <Teleport defer to="#app-header-actions">
    <RouterLink :to="{ name: 'home' }" class="icon-button" aria-label="Uz sākumu">
      <AppIcon name="home" size="var(--icon-size)" />
    </RouterLink>
  </Teleport>
  <div class="view document-detail" data-testid="document-detail">
    <PageHeading :title="!loading && !error && item ? documentTitle(item) : t('nav.document')" />
    <p v-if="loading" role="status">Atver dokumentu…</p>
    <template v-if="!loading && item">
      <div class="detail-meta">
        <span class="status-chip" :class="{ 'status-success': confirmed }">{{
          confirmed ? 'Apstiprināts' : 'Jāpārbauda dati'
        }}</span>
        <p class="small-muted">
          {{
            new Date(item.savedAt || item.updatedAt || item.createdAt).toLocaleDateString('lv-LV')
          }}
          · {{ t('scan.pageCount', { count: pages.length }) }}
        </p>
      </div>
      <p class="small-muted">
        {{
          frozen
            ? storageLabel('collections', route.query.collection)
            : storageLabel('sessions', saved.id)
        }}
      </p>
      <div class="detail-pages">
        <button
          v-for="(page, index) in pages"
          :key="page.id"
          :aria-label="'Apskatīt lapu ' + (index + 1)"
          @click="show(page, $event)"
        >
          <BlobImage :blob="page.thumbnail" alt="" /><span>{{ index + 1 }}. lapa</span>
        </button>
      </div>
      <v-btn variant="tonal" block @click="show(pages[0], $event)">Apskatīt oriģinālu</v-btn>
      <DocumentInformation :document="item" :session="saved" read-only />
      <section v-if="memberships.length" class="detail-memberships">
        <h3>Dokumentu komplekti</h3>
        <RouterLink
          v-for="set in memberships"
          :key="set.id"
          :to="{ name: 'collections', query: { collection: set.id } }"
          >{{ set.name }}</RouterLink
        >
      </section>
      <p v-if="frozen" class="small-muted">
        Komplektā saglabāta dokumenta versija. Sākotnējā melnraksta labojumi to nemaina.
      </p>
      <v-btn color="primary" block size="large" @click="pdf = true">Izveidot PDF</v-btn>
      <v-btn v-if="editable" variant="tonal" block @click="edit">{{
        frozen ? 'Rediģēt sākotnējo dokumentu' : 'Rediģēt'
      }}</v-btn>
      <AddToCollection
        v-if="!frozen"
        ref="collectionDialog"
        :controller="controller"
        :document-id="item.id"
      />
    </template>
    <ImagePreviewDialog
      :page="preview"
      :pages="pages"
      :return-focus="trigger"
      @select="preview = $event"
      @close="preview = null"
    />
    <SavedDocumentPdf
      v-if="pdf && item"
      ref="pdfDialog"
      :session="saved"
      :document-id="item.id"
      :collection="collectionSource"
      :confirmed="Boolean(confirmed)"
      @recorded="recordPdfRevision"
      @close="pdf = false"
    />
  </div>
</template>
<style>
.detail-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-8) var(--space-12);
}
.detail-pages {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 6rem), 1fr));
  gap: 12px;
  padding: 4px;
}
.detail-pages button {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 14px;
}
.detail-pages img {
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: contain;
  border-radius: 8px;
}
.detail-memberships {
  display: grid;
  gap: 12px;
}
.detail-memberships a {
  min-height: 44px;
  padding: 10px 0;
}
</style>
