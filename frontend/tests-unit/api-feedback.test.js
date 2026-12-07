import test from 'node:test'
import assert from 'node:assert/strict'
import { authFailure, errorMessage, responseErrorCode } from '../src/features/apiErrors.js'
import {
  clearNotifications,
  dismissNotification,
  notification,
  notify,
} from '../src/composables/useNotifications.js'

test('auth keeps credential errors generic while registration and password fields get precise messages', () => {
  const credentials = authFailure({ error: { code: 'credentials_invalid' } }, 422, 'login')
  assert.deepEqual(credentials.fields.email, ['Nepareiza e-pasta adrese vai parole.'])
  const duplicate = { error: { code: 'email_taken', fields: { email: 'email_taken' } } }
  assert.deepEqual(authFailure(duplicate, 422, 'login').fields.email, credentials.fields.email)
  assert.deepEqual(authFailure(duplicate, 422, 'register').fields.email, [
    'Konts ar šo e-pasta adresi jau pastāv.',
  ])
  const validation = authFailure(
    {
      error: {
        code: 'validation_failed',
        fields: { email: 'invalid_email', password: 'password_weak' },
      },
      errors: { email: ['MongoDB SECRET'] },
    },
    422,
    'register',
  )
  assert.deepEqual(validation.fields, {
    email: ['Lūdzu, ievadiet derīgu e-pasta adresi.'],
    password: ['Parole neatbilst drošības prasībām.'],
  })
  assert.deepEqual(
    authFailure(
      {
        error: {
          code: 'current_password_invalid',
          fields: { current_password: 'current_password_invalid' },
        },
      },
      422,
      'password',
    ).fields.current_password,
    ['Pašreizējā parole nav pareiza.'],
  )
})

test('machine codes override HTTP status and legacy or malformed responses never leak raw messages', () => {
  assert.equal(responseErrorCode({ error: { code: 'access_denied' } }, 401), 'access_denied')
  assert.match(authFailure(null, 401, 'me').message, /sesija ir beigusies/)
  assert.match(authFailure(null, 419, 'login').message, /drošības pārbaude/)
  assert.match(authFailure(null, 429, 'login').message, /Pārāk daudz/)
  assert.match(errorMessage('network', 'auth'), /sazināties ar serveri/)
  assert.match(errorMessage('timeout', 'auth'), /neatbildēja laikus/)
  assert.deepEqual(
    authFailure({ errors: { email: ['MongoDB SECRET'], trace: ['SECRET'] } }, 422, 'login').fields,
    { email: ['Pārbaudiet ievadīto vērtību.'] },
  )
})

test('registration maps rejected invitations to the invitation field', () => {
  const failure = authFailure(
    { error: { code: 'invitation_invalid', fields: { invitation_code: 'invitation_invalid' } } },
    422,
    'register',
  )
  assert.match(failure.fields.invitation_code[0], /Uzaicinājuma kods nav derīgs/)
})

test('recognition explains configuration, quota, rate limits and timeouts in Latvian', () => {
  for (const [code, message] of [
    ['ai_disabled', /ir izslēgta/],
    ['not_configured', /nav konfigurēta/],
    ['upstream_authentication', /noraidīja API atslēgu/],
    ['insufficient_quota', /nepietiek kredīta/],
    ['upstream_rate_limit', /OpenAI pieprasījumu limits/],
    ['test_limit', /lietotnes AI atpazīšanas limits/],
    ['timeout', /AI atpazīšana neatbildēja laikus/],
  ]) {
    assert.match(errorMessage(code, 'recognition'), message)
  }
})

test('notification queue handles four tones, repeated actions, expiry and sticky errors', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  context.after(clearNotifications)
  notify('success', 'Saglabāts')
  const id = notification.value.id
  notify('success', 'Saglabāts')
  assert.equal(notification.value.id, id)
  assert.equal(notification.value.type, 'success')
  context.mock.timers.tick(4000)
  assert.equal(notification.value, null)
  notify('error', 'Nepieciešama rīcība', { sticky: true })
  const pendingWarning = notify('warning', 'Jāpārbauda dati', { sticky: true })
  const resolvedWarning = notify('warning', 'Jāpārbauda savienojums', { sticky: true })
  notify('info', 'Informācija')
  notify('warning', 'Brīdinājums')
  notify('warning', 'Brīdinājums')
  dismissNotification(resolvedWarning)
  context.mock.timers.tick(60_000)
  assert.equal(notification.value.description, 'Nepieciešama rīcība')
  dismissNotification()
  assert.equal(notification.value.id, pendingWarning)
  dismissNotification()
  assert.equal(notification.value.type, 'warning')
  dismissNotification()
  assert.equal(notification.value, null)
  notify('info', 'Informācija')
  assert.equal(notification.value.type, 'info')
})
