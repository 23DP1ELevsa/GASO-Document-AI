import { exportSignature } from './model.js'

export function currentPdfGenerations(session) {
  return (session.documents || []).flatMap((document) => {
    const generation = currentPdfGeneration(session, document)
    return generation ? [generation] : []
  })
}

export function currentPdfGeneration(session, document, entries = session.pdfGenerations) {
  if (!document.pageIds.length || !Array.isArray(entries)) return
  const signature = exportSignature(session, document)
  return entries.find((entry) => entry?.documentId === document.id && entry.signature === signature)
}

// Older versions recorded only delivered PDFs. Import that evidence once when
// upgrading a local database or restoring older metadata.
export function migratePdfGenerations(root, collection) {
  if (Array.isArray(root.pdfGenerations)) return root
  const history = collection ? root.pdfExports : root.workflow?.exports
  const pdfGenerations = Array.isArray(history)
    ? history
        .filter(
          (entry) => typeof entry?.documentId === 'string' && typeof entry.signature === 'string',
        )
        .map(({ documentId, signature }) => ({ documentId, signature }))
    : []
  return { ...root, pdfGenerations }
}
