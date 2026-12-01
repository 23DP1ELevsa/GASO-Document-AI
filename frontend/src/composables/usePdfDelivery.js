import { ref } from 'vue'
import { deliverPdf, deliveryStatus } from '../features/pdf/fileDelivery.js'
import { PdfError } from '../features/pdf/model.js'
import { t } from '../locales'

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
      return result
    } catch (reason) {
      error.value = reason instanceof PdfError ? t(`pdf.errors.${reason.code}`) : reason.message
      return { status: 'error', code: reason.code }
    } finally {
      action.value = ''
    }
  }

  return { action, feedback, error, reset, run }
}
