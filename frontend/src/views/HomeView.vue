<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import DraftCard from '../components/DraftCard.vue'
import DocumentCard from '../components/DocumentCard.vue'
import PageHeading from '../components/PageHeading.vue'
import { t } from '../locales'
import { documentLocation, useDocumentList } from '../features/documents/useDocumentList.js'
import { useScanSession } from '../features/scanning/useScanSession'
import { errorCode } from '../features/scanning/errors'
import { workflowState } from '../features/documents/workflow.js'
const { drafts, items, loading, loadingDrafts, error, draftError, refresh } = useDocumentList()
const unfinished = computed(() =>
  drafts.value.filter((draft) => draft.pageIds.length && workflowState(draft).step < 4),
)
const router = useRouter(),
  session = useScanSession(),
  actionError = ref('')
async function start(source = null) {
  if (session.busy.value) return
  try {
    if (session.dirty.value && session.active.value?.pages.length) await session.save()
    session.newSession()
    await router.push({ name: 'scan', query: source ? { source } : {} })
  } catch (reason) {
    actionError.value = t('scan.errors.' + errorCode(reason))
  }
}
async function open(id) {
  try {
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
      :disabled="session.busy.value"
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
      :disabled="session.busy.value"
      @click="start('gallery')"
      ><AppIcon name="gallery" :size="20" />Izvēlēties no galerijas</v-btn
    >
    <p v-if="error || draftError || actionError" class="scan-error" role="alert">
      {{ actionError || t('scan.errors.' + (draftError || error))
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
          :busy="session.busy.value"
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
