import { ref, watch } from 'vue'
import { useDraftList } from '../scanning/useDraftList.js'
import { errorCode } from '../scanning/errors.js'
import { listCollections, loadCollection } from './collections.js'
import { collectionDocumentExport, currentExports } from './workflow.js'
import { exportSignature } from '../pdf/model.js'
import { documentPages, isConfirmationCurrent, unassignedPages } from './model.js'
import { pdfDiagnostic, pdfDiagnosticFailure, pdfDiagnosticsEnabled } from '../pdf/diagnostics.js'

export function useDocumentList() {
  const { drafts, loading: loadingDrafts, error: draftError, refresh } = useDraftList()
  const items = ref([])
  const partial = ref([])
  const loading = ref(false)
  const error = ref('')
  watch(
    [drafts, loadingDrafts],
    async ([sessions, readingDrafts], _, onCleanup) => {
      if (readingDrafts) return
      let active = true
      onCleanup(() => {
        active = false
      })
      loading.value = true
      error.value = ''
      try {
        const records = new Map()
        const draftSessions = new Map()
        for (const session of sessions) {
          draftSessions.set(session.id, session)
          const exports = currentExports(session)
          for (const document of session.documents.filter((item) => item.pageIds.length)) {
            const key = session.id + ':' + document.id
            records.set(key, {
              key,
              document,
              draftId: session.id,
              cover: documentPages(session, document)[0]?.thumbnail,
              confirmed: isConfirmationCurrent(session, document),
              exported: exports.some((item) => item.documentId === document.id),
              updatedAt: document.updatedAt || session.updatedAt,
              memberships: [],
            })
          }
        }
        const sets = await listCollections()
        const collections = await Promise.all(sets.map(({ id }) => loadCollection(id)))
        for (const collection of collections) {
          const set = sets.find(({ id }) => id === collection.id)
          for (const document of collection.documents) {
            const key = document.sessionId + ':' + (document.originalDocumentId || document.id)
            const entry = collectionDocumentExport(collection, document)
            const version = {
              key,
              document,
              collectionId: set.id,
              cover: document.pages[0]?.thumbnail,
              confirmed: isConfirmationCurrent({ pages: document.pages }, document),
              exported: Boolean(entry),
              updatedAt: document.savedAt,
              memberships: [set],
            }
            const existing = records.get(key)
            if (!existing) {
              records.set(key, version)
              continue
            }
            existing.memberships.push(set)
            if (!entry || existing.exported) continue
            const source = draftSessions.get(existing.draftId) || existing.document
            if (entry.signature === exportSignature(source, existing.document)) {
              existing.exported = true
              existing.pdfVersion = version
            } else {
              existing.pdfVersion ||= version
            }
          }
        }
        if (!active) return
        items.value = [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt)
        if (pdfDiagnosticsEnabled) {
          pdfDiagnostic('list.ready', {
            total: items.value.length,
            count: items.value.filter((item) => item.exported || item.pdfVersion).length,
          })
        }
        partial.value = sessions.filter(
          (session) => !session.documents.length || unassignedPages(session).length,
        )
      } catch (reason) {
        pdfDiagnosticFailure('list.failed', reason)
        if (active) error.value = errorCode(reason)
      } finally {
        if (active) loading.value = false
      }
    },
    { immediate: true },
  )
  return { drafts, items, partial, loading, loadingDrafts, error, draftError, refresh }
}

export function documentLocation(item) {
  return {
    name: 'document',
    params: { id: item.document.id },
    query: item.draftId ? { draft: item.draftId } : { collection: item.collectionId },
  }
}
