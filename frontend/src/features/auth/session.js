import { ref } from 'vue'
import {
  account,
  accountEvents,
  accountHeaders,
  accountRequestSignal,
  accountScope,
  cancelAccountRequests,
  checkAccountResponse,
  csrfHeaders,
  lockAccount,
} from './scope.js'
import { ApiError, authFailure, errorMessage } from '../apiErrors.js'
import {
  apiRequest,
  forgetMobileToken,
  hasMobileToken,
  mobileApi,
  restoreMobileToken,
  saveMobileToken,
} from '../api.js'
import { clearNotifications, notify } from '../../composables/useNotifications.js'

export const checkingSession = ref(true)
export const sessionMessage = ref('')
let initialSession
let refreshing
let authChannel
let changingAccount = false
let guestCsrfReady = false

const SESSION_NOTICE = 'gaso:session-notice'

async function request(path, { method = 'GET', data, signal } = {}) {
  if (!navigator.onLine) throw new ApiError('offline')
  const timeout = AbortSignal.timeout(15_000)
  let response
  try {
    response = await apiRequest((mobileApi ? '/api/auth/mobile/' : '/api/auth/') + path, {
      method,
      body: data ? JSON.stringify(data) : undefined,
      headers: {
        Accept: 'application/json',
        ...accountHeaders(),
        ...(data && { 'Content-Type': 'application/json' }),
      },
      cache: 'no-store',
      credentials: 'same-origin',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch {
    signal?.throwIfAborted()
    throw new ApiError(timeout.aborted ? 'timeout' : 'network')
  }
  signal?.throwIfAborted()
  if (response.status === 204) return
  const result = await response.json().catch(() => null)
  signal?.throwIfAborted()
  if (timeout.aborted) throw new ApiError('timeout', response.status)
  if (!response.ok) throw authFailure(result, response.status, path)
  if (result === null) throw new ApiError('invalid_response', response.status)
  return result
}

function assertUser(user) {
  if (
    !/^[a-f0-9]{24}$/.test(user?.id ?? '') ||
    ['firstName', 'lastName', 'email'].some((key) => typeof user[key] !== 'string')
  )
    throw new ApiError('invalid_response')
}

async function acceptMobileSession(result, expectedId) {
  assertUser(result?.user)
  if (expectedId && result.user.id !== expectedId) throw new ApiError('invalid_response')
  try {
    await saveMobileToken(result.token)
  } catch {
    throw new ApiError('secure_session_unavailable')
  }
  return result.user
}

function showSessionNotice(code) {
  sessionMessage.value = code
  notify('warning', errorMessage(code, 'auth'), {
    sticky: true,
    action: { label: 'Pārbaudīt sesiju vēlreiz', run: () => void refresh() },
  })
}

function reloadTo(hash) {
  history.replaceState(null, '', hash)
  location.reload()
}

function refresh() {
  if (refreshing || changingAccount) return refreshing
  if (mobileApi && !hasMobileToken()) return
  const signal = accountRequestSignal()
  refreshing = (async () => {
    try {
      const user = await request('me', { signal })
      if (changingAccount || signal.aborted) return
      if (account.value && account.value.id !== user.id) {
        lockAccount()
        return
      }
      assertUser(user)
      account.value = user
      if (sessionMessage.value) clearNotifications()
      sessionMessage.value = ''
    } catch (error) {
      if (changingAccount || signal.aborted) return
      if (account.value || error.code !== 'unauthenticated')
        showSessionNotice(error.code || 'network')
      if (mobileApi && !account.value && error.status === 401) await forgetMobileToken()
      lockAccount()
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

export function restoreSession() {
  if (initialSession) return initialSession
  accountEvents.addEventListener('locked', async () => {
    if (!changingAccount && navigator.onLine) {
      if (mobileApi && (!sessionMessage.value || sessionMessage.value === 'unauthenticated'))
        await forgetMobileToken()
      try {
        sessionStorage.setItem(SESSION_NOTICE, sessionMessage.value || 'unauthenticated')
      } catch {
        // The next page still requires sign-in.
      }
      reloadTo('#/login')
    }
  })
  try {
    const notice = sessionStorage.getItem(SESSION_NOTICE)
    sessionStorage.removeItem(SESSION_NOTICE)
    if (notice) showSessionNotice(notice)
  } catch {
    // Session verification works without browser storage.
  }
  if ('BroadcastChannel' in window) {
    authChannel = new BroadcastChannel('gaso-account')
    authChannel.onmessage = ({ data }) => {
      if (!account.value) return
      if (data?.accountId !== account.value.id) lockAccount()
      else refresh()
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (account.value && !document.hidden) refresh()
  })
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) location.reload()
  })
  window.addEventListener('offline', () => {
    showSessionNotice('offline')
    lockAccount()
  })
  window.addEventListener('online', () => {
    if (!account.value && sessionMessage.value === 'offline') {
      clearNotifications()
      sessionMessage.value = ''
      notify('info', 'Savienojums atjaunots. Varat pierakstīties.')
    }
  })
  setInterval(() => {
    if (account.value && !document.hidden) refresh()
  }, 60_000)
  const startup = mobileApi
    ? restoreMobileToken()
        .then(() => refresh())
        .catch(() => showSessionNotice('secure_session_unavailable'))
    : refresh()
  initialSession = startup.finally(() => {
    checkingSession.value = false
  })
  return initialSession
}

export async function enterAccount(mode, data) {
  if (changingAccount || account.value) return
  changingAccount = true
  try {
    const user = mobileApi
      ? await acceptMobileSession(await request(mode, { method: 'POST', data }))
      : await enterBrowserAccount(mode, data)
    assertUser(user)
    clearNotifications()
    sessionMessage.value = ''
    authChannel?.postMessage({ accountId: user.id })
    if (accountScope().signal.aborted) {
      // An offline lock ended the old data scope. A new page starts a fresh scope.
      reloadTo('#/')
      return
    }
    account.value = user
  } finally {
    changingAccount = false
  }
}

async function enterBrowserAccount(mode, data) {
  if (!guestCsrfReady || !csrfHeaders()['X-XSRF-TOKEN']) {
    await request('csrf-cookie')
    guestCsrfReady = true
  }
  let user
  try {
    user = await request(mode, { method: 'POST', data })
  } catch (error) {
    if (error.code !== 'csrf_expired' || !csrfHeaders()['X-XSRF-TOKEN']) throw error
    guestCsrfReady = false
    await request('csrf-cookie')
    user = await request(mode, { method: 'POST', data })
    guestCsrfReady = true
  }
  return user
}

export async function logoutAccount() {
  changingAccount = true
  cancelAccountRequests()
  try {
    try {
      await request('logout', { method: 'POST' })
    } catch (error) {
      if (mobileApi || error.status !== 419) throw error
      await request('csrf-cookie')
      await request('logout', { method: 'POST' })
    }
  } catch (error) {
    if (error.status !== 401) {
      changingAccount = false
      accountEvents.dispatchEvent(new Event('resume-requests'))
      throw error
    }
  }
  if (mobileApi) await forgetMobileToken()
  lockAccount()
  authChannel?.postMessage({ accountId: null })
  reloadTo('#/login')
}

export async function accountAction(path, options) {
  const rotating = mobileApi && ['password', 'sessions/revoke'].includes(path)
  if (rotating) {
    changingAccount = true
    cancelAccountRequests()
  }
  try {
    const result = await request(path, { ...options, signal: accountRequestSignal() })
    if (rotating) {
      try {
        await acceptMobileSession(result, account.value?.id)
      } catch (error) {
        await forgetMobileToken()
        changingAccount = false
        lockAccount()
        throw error
      }
      return
    }
    return result
  } catch (error) {
    if (rotating) changingAccount = false
    checkAccountResponse(error)
    throw error
  } finally {
    if (rotating) {
      changingAccount = false
      if (account.value) accountEvents.dispatchEvent(new Event('resume-requests'))
    }
  }
}
