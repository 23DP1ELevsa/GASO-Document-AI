<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import DraftCard from '../components/DraftCard.vue'
import DocumentCard from '../components/DocumentCard.vue'
import PageHeading from '../components/PageHeading.vue'
import { t } from '../locales'
import { documentLocation, useDocumentList } from '../features/documents/useDocumentList.js'
import { scanBusy } from '../features/scanning/scanActivity.js'
import { notifyFeedback } from '../composables/useNotifications.js'
import { errorCode } from '../features/scanning/errors'
import { workflowState } from '../features/documents/workflow.js'
const { drafts, items, loading, loadingDrafts, error, draftError, refresh } = useDocumentList()
const unfinished = computed(() =>
  drafts.value.filter((draft) => draft.pageIds.length && workflowState(draft).step < 4),
)
const router = useRouter(),
  actionError = ref('')
notifyFeedback({ error: actionError })
async function start(source = null) {
  if (scanBusy.value) return
  try {
    const { useScanSession } = await import('../features/scanning/useScanSession.js')
    const session = useScanSession()
    if (session.busy.value || router.currentRoute.value.name !== 'home') return
    if (session.dirty.value && session.active.value?.pages.length) await session.save()
    session.newSession()
    await router.push({ name: 'scan', query: source ? { source } : {} })
  } catch (reason) {
    actionError.value = t('scan.errors.' + errorCode(reason))
  }
}
async function open(id) {
  try {
    const { useScanSession } = await import('../features/scanning/useScanSession.js')
    const session = useScanSession()
    if (session.dirty.value && session.active.value?.pages.length) await session.save()
    await session.open(id)
    await router.push({ name: 'scan', query: { draft: id } })
  } catch (reason) {
    actionError.value = t('scan.errors.' + errorCode(reason))
  }
}
</script>
<template>
  <div class="view home-view">
    <PageHeading :title="t('nav.home')" />
    <button
      class="home-scan-card"
      :disabled="scanBusy"
      aria-label="Skenēt dokumentu"
      @click="start()"
    >
      <AppIcon name="camera" :size="26" />
      <strong>Skenēt dokumentu</strong>
      <AppIcon name="chevron" :size="20" />
    </button>
    <v-btn
      class="secondary-button"
      block
      size="x-large"
      variant="outlined"
      :disabled="scanBusy"
      @click="start('gallery')"
      ><AppIcon name="gallery" :size="20" />Izvēlēties no galerijas</v-btn
    >
    <p v-if="error || draftError" class="scan-error" role="alert">
      {{ t('scan.errors.' + (draftError || error))
      }}<v-btn v-if="error || draftError" variant="text" @click="refresh">{{
        t('scan.retry')
      }}</v-btn>
    </p>
    <p v-if="loading || loadingDrafts" role="status">{{ t('scan.loading') }}</p>
    <section v-if="unfinished.length" class="home-resume">
      <h2>Turpināt iesākto</h2>
      <div class="draft-grid">
        <DraftCard
          v-for="draft in unfinished.slice(0, 2)"
          :key="draft.id"
          :draft="draft"
          :busy="scanBusy"
          resumable-only
          @open="open"
        />
      </div>
    </section>
    <section class="home-recent" v-if="items.length">
      <div class="section-heading">
        <h2>Nesenie dokumenti</h2>
        <v-btn variant="text" :to="{ name: 'documents' }"
          >Visi<AppIcon name="chevron" :size="16"
        /></v-btn>
      </div>
      <div class="draft-grid">
        <DocumentCard
          v-for="item in items.slice(0, 4)"
          :key="item.key"
          :item="item"
          compact
          @open="router.push(documentLocation(item))"
        />
      </div>
    </section>
  </div>
</template>
