import {
  createDocument,
  assignPages,
  mergeDocuments,
  unassignedPages,
  documentPages,
  isConfirmationCurrent,
} from './model.js'
import { exportSignature } from '../pdf/model.js'
import { logPdfSignature } from '../pdf/diagnostics.js'
import { isOcrStale } from '../ocr/model.js'
import { AiError } from './openai.js'

export function navigationState(value = {}) {
  return {
    step: Number.isInteger(value?.step) && value.step >= 1 && value.step <= 4 ? value.step : null,
    documentId: typeof value?.documentId === 'string' ? value.documentId : null,
    ...(Array.isArray(value?.exports)
      ? {
          exports: value.exports.filter(
            (item) =>
              typeof item?.documentId === 'string' &&
              typeof item?.signature === 'string' &&
              typeof item?.filename === 'string' &&
              Number.isFinite(item?.downloadedAt),
          ),
        }
      : {}),
  }
}
export function workflowState(session) {
  const pages = session?.pages || []
  const documents = (session?.documents || []).filter((document) => document.pageIds.length)
  const grouped = Boolean(pages.length && documents.length && !unassignedPages(session).length)
  const reviewed =
    grouped && documents.every((document) => isConfirmationCurrent(session, document))
  const maximum = !pages.length ? 1 : documents.length ? 4 : 2
  const navigation = navigationState(session?.workflow)
  const recommended = !pages.length ? 1 : !grouped ? 2 : reviewed ? 4 : 3
  return {
    step: Math.min(navigation.step || recommended, maximum),
    maximum,
    grouped,
    reviewed,
    documents,
    documentId:
      documents.find((document) => document.id === navigation.documentId)?.id ||
      documents[0]?.id ||
      null,
    complete: [pages.length > 0, grouped, reviewed, false],
  }
}
export function asSingleDocument(session) {
  if (!session.pages.length) throw new Error('No pages')
  if (!session.documents.length)
    return createDocument(
      session,
      session.pages.map((page) => page.id),
    )
  let result = session
  const target = result.documents[0].id
  for (const source of session.documents.slice(1))
    result = mergeDocuments(result, target, source.id)
  return assignPages(
    result,
    session.pages.map((page) => page.id),
    target,
  )
}
export function groupAtBoundaries(session, starts = []) {
  const pages = unassignedPages(session)
  if (!pages.length) return session
  const ids = new Set(pages.map((page) => page.id))
  if (starts.some((id) => !ids.has(id))) throw new Error('Invalid boundary')
  const boundaries = new Set(starts)
  let result = session,
    group = []
  for (const page of pages) {
    if (group.length && boundaries.has(page.id)) {
      result = createDocument(result, group)
      group = []
    }
    group.push(page.id)
  }
  return group.length ? createDocument(result, group) : result
}
export function draftHasDocuments(draft) {
  const documents = (draft.documents || []).filter((document) => document.pageIds.length)
  const assigned = new Set(documents.flatMap((document) => document.pageIds))
  return Boolean(
    draft.pageIds.length && documents.length && draft.pageIds.every((id) => assigned.has(id)),
  )
}
export function currentExports(session) {
  return (session.workflow?.exports || []).filter((entry) => {
    const document = session.documents.find((item) => item.id === entry.documentId)
    const signature = document && exportSignature(session, document)
    logPdfSignature('workflow.signature', entry.signature, signature, {
      actual: session.revision,
      present: Boolean(document),
    })
    return document && entry.signature === signature
  })
}
export function pdfExportRecord(snapshot, outcome) {
  if (outcome?.status !== 'saved' && outcome?.status !== 'requested') return null
  return {
    documentId: snapshot.documentId,
    signature: snapshot.signature,
    filename: outcome.name || snapshot.metadata.filename,
    downloadedAt: Date.now(),
  }
}

export function collectionDocumentExport(collection, document) {
  return collection.pdfExports?.find(
    (entry) =>
      entry.documentId === document.id && entry.signature === exportSignature(document, document),
  )
}
export function draftIsDownloaded(draft) {
  const documents = (draft.documents || []).filter((item) => item.pageIds.length)
  return (
    draftHasDocuments(draft) &&
    documents.every((document) =>
      draft.workflow?.exports?.some((item) => item.documentId === document.id),
    )
  )
}
export async function recognizeDocument(
  session,
  ocr,
  id,
  languages,
  confirmRerun = () => true,
  options = {},
) {
  if (options.consent !== true) throw new AiError('consent_required')
  if (options.signal?.aborted) throw new AiError('cancelled')
  await session.analyzeDocument(id, { ...options, provider: 'openai' })
  options.onProgress?.({ phase: 'saving' })
  await session.save()
  return { cancelled: false, incomplete: false }
}
