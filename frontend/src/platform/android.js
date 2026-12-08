import { Capacitor } from '@capacitor/core'
import { account, accountEvents } from '../features/auth/scope.js'
import {
  pdfDiagnostic,
  pdfDiagnosticsEnabled,
  pdfDeliveryMetrics,
} from '../features/pdf/diagnostics.js'

export async function setupAndroid(router) {
  if (Capacitor.getPlatform() !== 'android') return
  const [{ App }, { SplashScreen }] = await Promise.all([
    import('@capacitor/app'),
    import('@capacitor/splash-screen'),
  ])
  if (pdfDiagnosticsEnabled) {
    document.addEventListener('visibilitychange', () => {
      pdfDiagnostic('web.visibility', {
        active: !document.hidden,
        present: Boolean(account.value),
        online: navigator.onLine,
      })
    })
    accountEvents.addEventListener('locked', () => pdfDiagnostic('web.account.locked'))
    void App.addListener('appRestoredResult', (result) => {
      if (result.pluginId === 'PdfFiles' && result.methodName === 'save') {
        pdfDiagnostic('web.restoredResult', {
          ...pdfDeliveryMetrics(result.data),
          ready: result.success === true,
        })
      }
    }).catch(() => {})
  }
  await App.addListener('backButton', () => {
    if (document.querySelector('.v-overlay--active:is(.v-menu, .collection-assignment-dialog)')) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      return
    }
    if (!window.dispatchEvent(new Event('gaso:back', { cancelable: true }))) return
    const { name } = router.currentRoute.value
    const { back } = router.options.history.state
    if (name === 'home' || name === 'login') App.exitApp()
    else if (['documents', 'profile'].includes(name)) router.replace({ name: 'home' })
    else if (name === 'profile-password' && back !== '/profile') router.replace({ name: 'profile' })
    else if (name === 'register' && back !== '/login') router.replace({ name: 'login' })
    else if (back) router.back()
    else router.replace('/')
  })
  await SplashScreen.hide()
}
