import { ref } from 'vue'
import { deliverPdf, deliveryStatus, isNativePdf } from '../features/pdf/fileDelivery.js'
import {
  beginNativePdfSave,
  finishNativePdfSave,
  recordPdfExport,
} from '../features/pdf/exportHistory.js'
import { errorMessage } from '../features/apiErrors.js'
import { notify } from './useNotifications.js'

export function usePdfDelivery() {
  const action = ref('')
  const feedback = ref('')
  const error = ref('')

  function reset() {
    feedback.value = error.value = ''
  }

  async function run(kind, blob, filename, verify, source) {
    if (action.value || !blob) return
    action.value = kind
    reset()
    let pendingId
    try {
      const beforeSave =
        kind === 'save' && source && isNativePdf
          ? async (id) => {
              await beginNativePdfSave(id, source)
              pendingId = id
            }
          : undefined
      const result = await deliverPdf(kind, blob, filename, verify, beforeSave)
      feedback.value = deliveryStatus(result.status)
      if (feedback.value) notify(result.status === 'saved' ? 'success' : 'info', feedback.value)
      if (kind !== 'save' || !source) return result
      try {
        const recorded = pendingId
          ? await finishNativePdfSave({ ...result, id: pendingId })
          : await recordPdfExport(source, result)
        return { ...result, recorded }
      } catch (historyError) {
        return { ...result, historyError }
      }
    } catch (reason) {
      if (pendingId) await finishNativePdfSave({ id: pendingId, status: 'error' }).catch(() => {})
      const fallback = {
        save: 'Neizdevās saglabāt PDF failu.',
        open: 'Neizdevās atvērt PDF failu.',
        share: 'Neizdevās kopīgot PDF failu.',
      }
      error.value = errorMessage(reason, 'pdf', fallback[kind])
      notify(reason?.code === 'noViewer' ? 'warning' : 'error', error.value)
      return { status: 'error', code: reason?.code }
    } finally {
      action.value = ''
    }
  }

  return { action, feedback, error, reset, run }
}
