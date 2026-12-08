import { Capacitor, registerPlugin } from '@capacitor/core'

export const PdfFiles = registerPlugin('PdfFiles')
export const pdfDiagnosticsEnabled =
  typeof __GASO_PDF_DIAGNOSTICS__ !== 'undefined' &&
  __GASO_PDF_DIAGNOSTICS__ &&
  Capacitor.getPlatform() === 'android'

export function pdfDiagnostic(event, fields = {}) {
  if (!pdfDiagnosticsEnabled) return
  const metrics = Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) => typeof value === 'boolean' || Number.isSafeInteger(value),
    ),
  )
  void PdfFiles.diagnostic({ event, fields: metrics }).catch(() => {})
}

export function pdfDeliveryMetrics(outcome) {
  return {
    present: Boolean(outcome),
    saved: outcome?.status === 'saved',
    cancelled: outcome?.status === 'cancelled',
  }
}

export function pdfDiagnosticFailure(event, reason) {
  pdfDiagnostic(event, {
    conflict: reason?.status === 409 || reason?.code === 'conflict',
    quota: reason?.name === 'QuotaExceededError',
    aborted: reason?.name === 'AbortError',
  })
}

export function logPdfSignature(event, expected, actual, fields = {}) {
  if (!pdfDiagnosticsEnabled) return
  const sameSignature = typeof expected === 'string' && expected === actual
  let parts = {}
  if (!sameSignature && typeof expected === 'string' && typeof actual === 'string') {
    try {
      const left = JSON.parse(expected)
      const right = JSON.parse(actual)
      const samePart = (index) => JSON.stringify(left[index]) === JSON.stringify(right[index])
      parts = {
        samePages: samePart(0),
        sameValues: samePart(1),
        sameFields: samePart(2),
        sameConfirmation: samePart(3),
      }
    } catch {
      // Older or invalid signatures still produce a comparison result.
    }
  }
  pdfDiagnostic(event, { ...fields, ...parts, sameSignature })
}
