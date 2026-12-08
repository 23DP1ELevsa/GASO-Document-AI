<script setup>
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import DraftCard from '../components/DraftCard.vue'
import DocumentCard from '../components/DocumentCard.vue'
import EmptyState from '../components/EmptyState.vue'
import PageHeading from '../components/PageHeading.vue'
import AppIcon from '../components/AppIcon.vue'
import { documentLocation, useDocumentList } from '../features/documents/useDocumentList.js'
import { documentTitle } from '../features/documents/presentation.js'
import { useScanSession } from '../features/scanning/useScanSession.js'
import { errorCode } from '../features/scanning/errors.js'
import { t } from '../locales'
import { notifyFeedback } from '../composables/useNotifications.js'
import { pdfDiagnostic, pdfDiagnosticsEnabled } from '../features/pdf/diagnostics.js'
const router = useRouter(),
  scanner = useScanSession()
const { loadingDrafts, error, draftError, refresh, items, partial, loading } = useDocumentList()
const actionError = ref('')
const success = ref('')
notifyFeedback({ success, error: actionError })
const query = ref('')
const filter = ref('all')
const filters = [
  { value: 'all', label: 'Visi' },
  { value: 'draft', label: 'Iesāktie' },
  { value: 'pdf', label: 'PDF' },
]
const search = computed(() => query.value.trim().normalize('NFC').toLocaleLowerCase('lv'))
const matches = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .toLocaleLowerCase('lv')
    .includes(search.value)
const filtered = computed(() =>
  items.value
    .map((item) => (filter.value === 'pdf' ? item.pdfVersion || item : item))
    .filter(
      ({ document, exported }) =>
        (filter.value === 'all' || (filter.value === 'pdf' ? exported : !exported)) &&
        [
          documentTitle(document),
          t('grouping.types.' + (document.values.document_type || 'unknown')),
          document.values.document_number,
          document.values.invoice_number,
          document.values.contract_number,
        ].some(matches),
    ),
)
if (pdfDiagnosticsEnabled) {
  watch([filter, filtered, loading, loadingDrafts], () => {
    if (filter.value === 'pdf' && !loading.value && !loadingDrafts.value) {
      pdfDiagnostic('list.pdfFilter', {
        count: filtered.value.length,
        search: Boolean(search.value),
      })
    }
  })
}
const draftMatches = computed(() =>
  filter.value === 'pdf'
    ? []
    : partial.value.filter(
        (draft) =>
          draft.documents.some((item) => matches(documentTitle(item))) ||
          matches('Skenēts dokuments'),
      ),
)
const sections = computed(() => [
  { title: 'Jāpārbauda', items: filtered.value.filter((item) => !item.confirmed) },
  { title: 'Apstiprināti dokumenti', items: filtered.value.filter((item) => item.confirmed) },
])
async function resume(id) {
  try {
    if (scanner.dirty.value) await scanner.save()
    await scanner.open(id)
    await router.push({ name: 'scan', query: { draft: id } })
  } catch (reason) {
    actionError.value = t('scan.errors.' + errorCode(reason))
  }
}
async function open(item) {
  try {
    if (scanner.dirty.value) await scanner.save()
    await router.push(documentLocation(item))
  } catch (reason) {
    actionError.value = t('scan.errors.' + errorCode(reason))
  }
}
async function start() {
  try {
    if (scanner.dirty.value) await scanner.save()
    scanner.newSession()
    await router.push('/scan')
  } catch (reason) {
    actionError.value = t('scan.errors.' + errorCode(reason))
  }
}
async function remove(id) {
  if (
    !window.confirm(
      'Dzēst skenēšanas sesiju un visus tajā esošos dokumentus? Komplektos saglabātās versijas paliks pieejamas.',
    )
  )
    return
  try {
    await scanner.discard(id)
    success.value = 'Sesija dzēsta.'
    await refresh()
  } catch (reason) {
    actionError.value = t('scan.errors.' + errorCode(reason))
  }
}
</script>
<template>
  <div class="view document-list-view">
    <div class="section-heading">
      <PageHeading :title="t('nav.documents')" />
      <v-btn variant="text" :to="{ name: 'collections' }"
        ><AppIcon name="folder" :size="19" />Komplekti</v-btn
      >
    </div>
    <div v-if="error || draftError" class="scan-error" role="alert">
      {{ t('scan.errors.' + (draftError || error))
      }}<v-btn variant="text" @click="refresh">Mēģināt vēlreiz</v-btn>
    </div>
    <label class="document-search">
      <AppIcon name="search" :size="20" />
      <input
        v-model="query"
        type="search"
        aria-label="Meklēt dokumentus"
        placeholder="Meklēt dokumentus"
      />
    </label>
    <div class="document-filters" role="group" aria-label="Dokumentu filtrs">
      <button
        v-for="item in filters"
        :key="item.value"
        :aria-pressed="filter === item.value"
        @click="filter = item.value"
      >
        {{ item.label }}
      </button>
    </div>
    <p v-if="loading || loadingDrafts" role="status">Atver saglabātos dokumentus…</p>
    <template v-else>
      <section v-if="draftMatches.length">
        <h2 class="draft-section-title">Nepabeigti melnraksti</h2>
        <div class="draft-grid">
          <DraftCard
            v-for="draft in draftMatches"
            :key="draft.id"
            :draft="draft"
            :busy="scanner.busy.value"
            @open="resume"
            @remove="remove"
          />
        </div>
      </section>
      <section v-for="section in sections.filter((item) => item.items.length)" :key="section.title">
        <h2 class="draft-section-title">{{ section.title }}</h2>
        <div class="draft-grid">
          <DocumentCard
            v-for="item in section.items"
            :key="item.key"
            :item="item"
            :disabled="scanner.busy.value"
            @open="open"
            @remove="remove"
          />
        </div>
      </section>
      <p
        v-if="(query || filter !== 'all') && !filtered.length && !draftMatches.length"
        class="small-muted"
        role="status"
      >
        Nav atbilstošu dokumentu
      </p>
      <EmptyState
        v-else-if="!partial.length && !items.length"
        title="Vēl nav saglabātu dokumentu"
        description="Nofotografējiet pirmo dokumentu. Pēc saglabāšanas tas būs pieejams šeit."
      >
        <v-btn color="primary" :disabled="scanner.busy.value" @click="start"
          >Skenēt dokumentu</v-btn
        >
      </EmptyState>
    </template>
  </div>
</template>
<style>
.document-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-inline: 12px;
  background: rgb(var(--v-theme-surface));
  border: 1px solid var(--border);
  border-radius: 8px;
}
.document-search input {
  width: 100%;
  min-width: 0;
  min-height: 48px;
  font-size: 16px;
}
.document-search:focus-within {
  outline: 2px solid rgb(var(--v-theme-primary));
}
.document-filters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  background: var(--soft);
  border-radius: 8px;
}
.document-filters button {
  min-height: 48px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 700;
}
.document-filters button[aria-pressed='true'] {
  background: var(--blue-soft);
  color: var(--accent-text);
}
</style>
