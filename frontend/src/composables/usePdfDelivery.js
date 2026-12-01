import { ref } from 'vue'
import { deliverPdf, deliveryStatus } from '../features/pdf/fileDelivery.js'
import { errorMessage } from '../features/apiErrors.js'
import { notify } from './useNotifications.js'

export function usePdfDelivery() {
  const action = ref('')
  const feedback = ref('')
  const error = ref('')

  function reset() {
    feedback.value = error.value = ''
  }

  async function run(kind, blob, filename, verify) {
    if (action.value || !blob) return
    action.value = kind
    reset()
    try {
      const result = await deliverPdf(kind, blob, filename, verify)
      feedback.value = deliveryStatus(result.status)
      if (feedback.value) notify(result.status === 'saved' ? 'success' : 'info', feedback.value)
      return result
    } catch (reason) {
      const fallback = {
        save: 'Neizdevās saglabāt PDF failu.',
        open: 'Neizdevās atvērt PDF failu.',
        share: 'Neizdevās kopīgot PDF failu.',
      }
      error.value = errorMessage(reason, 'pdf', fallback[kind])
      notify(reason?.code === 'noViewer' ? 'warning' : 'error', error.value)
      return { status: 'error', code: reason.code }
    } finally {
      action.value = ''
    }
  }

  return { action, feedback, error, reset, run }
}
