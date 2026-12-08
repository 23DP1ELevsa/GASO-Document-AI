import { accountScope } from '../auth/scope.js'
import { pdfExportRecord, navigationState } from '../documents/workflow.js'
import { transaction } from '../scanning/draftRepository.js'
import { announceDraftsChanged } from '../scanning/scanActivity.js'
import { queueChange, storageEvents, SYNC_STORE } from '../storage/queue.js'
import { exportSignature, PdfError } from './model.js'
import { PdfFiles } from './nativeFiles.js'

const pendingKey = (id) => ['pdf-save', id]
const liveSaves = new Set()

export function pdfExportSource(snapshot, collectionId) {
  return {
    kind: collectionId ? 'collections' : 'sessions',
    id: collectionId || snapshot.sessionId,
    filename: snapshot.metadata.filename,
    documents: (snapshot.documents || [snapshot]).map(({ documentId, signature }) => ({
      documentId,
      signature,
    })),
  }
}

function readRecords(store, ids, read) {
  const records = new Array(ids.length)
  let remaining = ids.length
  for (const [index, id] of ids.entries()) {
    store.get(id).onsuccess = ({ target }) => {
      records[index] = target.result
      if (--remaining === 0) read(records)
    }
  }
}

function commitPdfMetadata(source, entries, { pendingId, generationRevision } = {}) {
  const { kind, id } = source
  const collection = kind === 'collections'
  const rootName = collection ? 'collections' : 'drafts'
  const recordsName = collection ? 'savedDocuments' : 'pages'
  const generation = generationRevision !== undefined
  return transaction(
    [rootName, recordsName, SYNC_STORE, ...(pendingId ? ['accountMeta'] : [])],
    'readwrite',
    (tx, result, fail) => {
      const rootStore = tx.objectStore(rootName)
      const records = tx.objectStore(recordsName)
      const changed = () => fail(new PdfError('sourceChanged'))
      rootStore.get(id).onsuccess = ({ target }) => {
        const root = target.result
        if (!root || (generation && root.revision !== generationRevision)) return changed()
        const commit = () => {
          const previous =
            (generation
              ? root.pdfGenerations
              : collection
                ? root.pdfExports
                : root.workflow?.exports) || []
          const updates = entries.filter(
            (entry) =>
              !previous.some(
                (existing) =>
                  existing.documentId === entry.documentId &&
                  existing.signature === entry.signature &&
                  (generation || existing.downloadedAt >= entry.downloadedAt),
              ),
          )
          if (pendingId) tx.objectStore('accountMeta').delete(pendingKey(pendingId))
          if (!updates.length) return result({ saved: root, previousRevision: root.revision })
          const exports = previous.filter(
            (entry) => !updates.some((item) => item.documentId === entry.documentId),
          )
          exports.push(...updates)
          const saved = {
            ...root,
            ...(generation
              ? { pdfGenerations: exports }
              : collection
                ? { pdfExports: exports }
                : { workflow: navigationState({ ...root.workflow, exports }) }),
            revision: root.revision + 1,
            updatedAt: Date.now(),
          }
          rootStore.put(saved)
          queueChange(tx, kind, id)
          result({ saved, previousRevision: root.revision })
        }

        // Check the source within the write transaction before recording PDF metadata.
        if (collection) {
          const ids = entries.map((entry) => entry.documentId)
          if (ids.some((documentId) => !root.documentIds.includes(documentId))) return changed()
          readRecords(records, ids, (documents) => {
            if (
              documents.some(
                (document, index) =>
                  !document || exportSignature(document, document) !== entries[index].signature,
              )
            )
              return changed()
            commit()
          })
        } else {
          const [entry] = entries
          const document = root.documents?.find((item) => item.id === entry.documentId)
          if (!document?.pageIds.length) return changed()
          readRecords(records, document.pageIds, (pages) => {
            if (
              pages.some((page) => !page) ||
              exportSignature({ pages }, document) !== entry.signature
            )
              return changed()
            commit()
          })
        }
      }
    },
  )
}

export async function recordPdfExport(source, outcome, pendingId) {
  const entries = source.documents
    .map((document) =>
      pdfExportRecord({ ...document, metadata: { filename: source.filename } }, outcome),
    )
    .filter(Boolean)
  if (!entries.length) return
  return persistPdfMetadata(source, entries, { pendingId })
}

export function recordPdfGeneration(source, generationRevision) {
  return persistPdfMetadata(source, source.documents, { generationRevision })
}

async function persistPdfMetadata(source, entries, options) {
  const { saved, previousRevision } = await commitPdfMetadata(source, entries, options)
  if (saved.revision !== previousRevision) {
    storageEvents.dispatchEvent(
      new CustomEvent('pdf-metadata', {
        detail: { kind: source.kind, saved, previousRevision },
      }),
    )
    announceDraftsChanged()
  }
  return saved
}

export async function beginNativePdfSave(id, source) {
  liveSaves.add(id)
  try {
    await transaction(['accountMeta'], 'readwrite', (tx) => {
      tx.objectStore('accountMeta').add({ id, source }, pendingKey(id))
    })
  } catch (reason) {
    liveSaves.delete(id)
    throw reason
  }
}

async function removePending(id) {
  await transaction(['accountMeta'], 'readwrite', (tx) => {
    tx.objectStore('accountMeta').delete(pendingKey(id))
  })
}

async function applyNativeResult(outcome) {
  const { id } = outcome
  const { signal, id: owner } = accountScope()
  if (!owner || !id) return
  const pending = await transaction(['accountMeta'], 'readonly', (tx, result) => {
    tx.objectStore('accountMeta').get(pendingKey(id)).onsuccess = ({ target }) =>
      result(target.result)
  })
  if (!pending) return
  signal.throwIfAborted()
  let saved
  try {
    if (outcome.status === 'saved') saved = await recordPdfExport(pending.source, outcome, id)
    else if (['cancelled', 'error'].includes(outcome.status)) await removePending(id)
    else return
  } catch (reason) {
    if (reason?.code !== 'sourceChanged') throw reason
    signal.throwIfAborted()
    await removePending(id)
    void PdfFiles.ackSaveResult({ id }).catch(() => {})
    throw reason
  }
  void PdfFiles.ackSaveResult({ id }).catch(() => {})
  return saved
}

export async function finishNativePdfSave(outcome) {
  try {
    return await applyNativeResult(outcome)
  } finally {
    liveSaves.delete(outcome.id)
  }
}

export async function recoverNativePdfSaves(restored) {
  const { signal, id } = accountScope()
  if (!id) return
  if (restored?.id && !liveSaves.has(restored.id)) await applyNativeResult(restored).catch(() => {})
  const pending = await transaction(['accountMeta'], 'readonly', (tx, result) => {
    const range = IDBKeyRange.bound(['pdf-save'], ['pdf-save', '\uffff'])
    tx.objectStore('accountMeta').getAll(range).onsuccess = ({ target }) => result(target.result)
  })
  for (const { id } of pending) {
    signal.throwIfAborted()
    if (liveSaves.has(id)) continue
    const outcome = await PdfFiles.getSaveResult({ id }).catch(() => null)
    signal.throwIfAborted()
    if (outcome?.status && !liveSaves.has(id))
      await applyNativeResult({ ...outcome, id }).catch(() => {})
  }
}
