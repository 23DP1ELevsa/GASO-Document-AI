import { registerPlugin } from '@capacitor/core'

export const mobileApi = import.meta.env?.MODE === 'android-production'
const origin = mobileApi ? import.meta.env.VITE_API_BASE_URL : ''
const SecureSession = registerPlugin('SecureSession')
let token

export function apiRequest(path, options, fetcher = globalThis.fetch) {
  if (!mobileApi) return fetcher(path, options)
  return fetcher(origin + path, {
    ...options,
    credentials: 'omit',
    redirect: 'error',
    headers: {
      ...options.headers,
      ...(token &&
        !['/api/auth/mobile/login', '/api/auth/mobile/register'].includes(path) && {
          Authorization: 'Bearer ' + token,
        }),
    },
  })
}

export async function restoreMobileToken() {
  if (!mobileApi) return
  const saved = await SecureSession.read({ origin })
  token = saved.token
}

export function hasMobileToken() {
  return Boolean(token)
}

export async function saveMobileToken(value) {
  if (!/^[a-f0-9]{24}\|[A-Za-z0-9_-]{20,128}$/.test(value ?? ''))
    throw new Error('Invalid mobile session')
  await SecureSession.write({ origin, token: value })
  token = value
}

export async function forgetMobileToken() {
  token = undefined
  // The token is already expired or revoked at this point.
  await SecureSession.clear().catch(() => {})
}
