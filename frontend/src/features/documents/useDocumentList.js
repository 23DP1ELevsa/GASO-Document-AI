import { ref, watch } from 'vue'
import { useDraftList } from '../scanning/useDraftList.js'
import { errorCode } from '../scanning/errors.js'
import { listCollections, loadCollection } from './collections.js'
import { currentPdfGeneration } from '../pdf/generationState.js'
import { exportSignature } from '../pdf/model.js'
import { documentPages, isConfirmationCurrent, unassignedPages } from './model.js'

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
        for (const session of sessions) {
          for (const document of session.documents.filter((item) => item.pageIds.length)) {
            const key = session.id + ':' + document.id
            records.set(key, {
              key,
              document,
              draftId: session.id,
              cover: documentPages(session, document)[0]?.thumbnail,
              confirmed: isConfirmationCurrent(session, document),
              pdfReady: Boolean(currentPdfGeneration(session, document)),
              signature: exportSignature(session, document),
              updatedAt: document.updatedAt || session.updatedAt,
              memberships: [],
            })
          }
        }
        const sets = await listCollections()
        const snapshots = (
          await Promise.all(
            sets.map(async (set) => {
              const collection = await loadCollection(set.id)
              return collection.documents.map((document) => ({
                document,
                set,
                pdfGenerations: collection.pdfGenerations,
              }))
            }),
          )
        )
          .flat()
          .sort((a, b) => b.document.savedAt - a.document.savedAt)
        for (const { document, set, pdfGenerations } of snapshots) {
          const key = document.sessionId + ':' + (document.originalDocumentId || document.id)
          const pdfReady = Boolean(currentPdfGeneration(document, document, pdfGenerations))
          const signature = exportSignature(document, document)
          const existing = records.get(key)
          if (existing) {
            existing.memberships.push(set)
            if (existing.signature === signature && pdfReady) existing.pdfReady = true
            continue
          }
          records.set(key, {
            key,
            document,
            collectionId: set.id,
            cover: document.pages[0]?.thumbnail,
            confirmed: isConfirmationCurrent(document, document),
            pdfReady,
            signature,
            updatedAt: document.savedAt,
            memberships: [set],
          })
        }
        if (!active) return
        items.value = [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt)
        partial.value = sessions.filter(
          (session) => !session.documents.length || unassignedPages(session).length,
        )
      } catch (reason) {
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
