import { Capacitor } from '@capacitor/core'
import { PDF_LIMITS, PdfError } from './model.js'
import { PdfFiles, pdfDiagnostic, pdfDeliveryMetrics } from './diagnostics.js'

const MIME = 'application/pdf'
const CHUNK_BYTES = 512 * 1024
const URL_LIFETIME = 60_000
export const isNativePdf = Capacitor.isNativePlatform()

export async function validatePdf(blob) {
  if (!(blob instanceof Blob) || blob.type !== MIME || blob.size > PDF_LIMITS.outputBytes)
    throw new PdfError('invalidFile')
  const [header, tail] = await Promise.all([blob.slice(0, 5).text(), blob.slice(-64).text()])
  if (header !== '%PDF-' || !tail.trimEnd().endsWith('%%EOF')) throw new PdfError('invalidFile')
}

export function nativePdfName(name) {
  const stem = String(name)
    .normalize('NFC')
    .replace(/\.pdf$/i, '')
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
  const encoder = new TextEncoder()
  let baseName = ''
  let bytes = 0
  for (const character of stem) {
    bytes += encoder.encode(character).length
    if (bytes > 216) break
    baseName += character
  }
  return `${baseName || 'Dokuments'}.pdf`
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',', 2)[1])
    reader.onerror = () => reject(new PdfError('file'))
    reader.readAsDataURL(blob)
  })
}

let nativeBusy = false
async function deliverNative(action, blob, filename) {
  if (nativeBusy) throw new PdfError('busy')
  const target = { id: crypto.randomUUID(), name: nativePdfName(filename), size: blob.size }
  nativeBusy = true
  let handedOff = false
  try {
    for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
      const data = await base64(blob.slice(offset, offset + CHUNK_BYTES))
      await PdfFiles.stage({ ...target, offset, data })
    }
    if (action === 'save') pdfDiagnostic('delivery.dispatch')
    const result = await PdfFiles[action](target)
    if (action === 'save') pdfDiagnostic('delivery.result', pdfDeliveryMetrics(result))
    handedOff = result.status === 'opened' || result.status === 'shared'
    return result
  } catch (reason) {
    if (action === 'save') pdfDiagnostic('delivery.failed')
    const code = ['busy', 'noViewer', 'noShare'].includes(reason.code) ? reason.code : 'file'
    throw new PdfError(code)
  } finally {
    if (!handedOff) await PdfFiles.discard(target).catch(() => {})
    nativeBusy = false
  }
}

function deliverBrowser(action, blob, name, tab) {
  if (action === 'share') {
    const files = [new File([blob], name, { type: MIME })]
    if (!navigator.canShare?.({ files })) throw new PdfError('noShare')
    return navigator.share({ files }).then(
      () => ({ status: 'shared' }),
      (error) => {
        if (error.name === 'AbortError') return { status: 'cancelled' }
        throw new PdfError('shareFailed')
      },
    )
  }
  if (tab?.closed) return { status: 'cancelled' }
  const url = URL.createObjectURL(blob)
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME)
  if (action === 'open') {
    tab.location.replace(url)
    return { status: 'opened' }
  }
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.hidden = true
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  return { status: 'requested', name }
}

// The caller publishes a prepared PDF only after validatePdf succeeds.
export async function deliverPdf(action, blob, filename, verify) {
  let tab
  if (!isNativePdf && action === 'open') {
    tab = window.open('about:blank', '_blank')
    if (!tab) throw new PdfError('popup')
    tab.opener = null
  }
  try {
    if (verify) await verify()
    return isNativePdf
      ? await deliverNative(action, blob, filename)
      : await deliverBrowser(action, blob, filename, tab)
  } catch (reason) {
    tab?.close()
    throw reason
  }
}

const messages = {
  saved: 'PDF saglabāts.',
  requested: 'Lejupielāde pieprasīta. Pārbaudiet pārlūka lejupielādes.',
  shared: 'PDF nodots kopīgošanai.',
  cancelled: 'Darbība atcelta.',
}
export const deliveryStatus = (status) => messages[status] || ''
