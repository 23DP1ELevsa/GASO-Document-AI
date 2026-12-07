import { t } from '../locales/index.js'

const common = {
  unauthenticated: 'Jūsu sesija ir beigusies. Lūdzu, pierakstieties vēlreiz.',
  csrf_expired: 'Sesijas drošības pārbaude neizdevās. Mēģiniet vēlreiz.',
  network: 'Neizdevās sazināties ar serveri. Pārbaudiet savienojumu un mēģiniet vēlreiz.',
  timeout: 'Serveris neatbildēja laikus. Mēģiniet vēlreiz.',
  rate_limit: 'Pārāk daudz mēģinājumu. Uzgaidiet un mēģiniet vēlreiz.',
  access_denied: 'Jums nav piekļuves šai darbībai.',
  offline: 'Nav savienojuma. Pārbaudiet savienojumu un mēģiniet vēlreiz.',
}
const credentials = 'Nepareiza e-pasta adrese vai parole.'
const fields = {
  required: 'Aizpildiet šo lauku.',
  invalid_email: 'Lūdzu, ievadiet derīgu e-pasta adresi.',
  work_email: 'Izmantojiet atļautu darba e-pasta adresi.',
  invitation_invalid: 'Uzaicinājuma kods nav derīgs. Pārbaudiet kodu un darba e-pasta adresi.',
  email_taken: 'Konts ar šo e-pasta adresi jau pastāv.',
  credentials_invalid: credentials,
  password_weak: 'Parole neatbilst drošības prasībām.',
  confirmed: 'Paroles nesakrīt.',
  current_password_invalid: 'Pašreizējā parole nav pareiza.',
  invalid_value: 'Pārbaudiet ievadīto vērtību.',
}
const contexts = {
  auth: {
    default: 'Neizdevās pabeigt darbību ar kontu. Mēģiniet vēlreiz.',
    credentials_invalid: credentials,
    validation_failed: 'Pārbaudiet atzīmētos laukus.',
    secure_session_unavailable: 'Neizdevās droši saglabāt sesiju ierīcē. Mēģiniet vēlreiz.',
  },
  storage: {
    default: 'Neizdevās sinhronizēt dokumentus. Mēģiniet vēlreiz.',
    storage_disabled: 'Dokumentu sinhronizācija pašlaik nav pieejama.',
    sync_busy: 'Pagaidiet, līdz pašreizējā darbība ir pabeigta.',
    revision_conflict: 'Dokumentam ir divas atšķirīgas versijas. Izvēlieties, kuru paturēt.',
    local_revision_conflict: 'Dokuments ir mainīts. Atveriet to vēlreiz.',
    invalid_backup: 'Neizdevās atvērt rezerves kopiju. Pārbaudiet failu.',
    backup_account_mismatch: 'Rezerves kopija nepieder šim kontam.',
    backup_requires_empty: 'Rezerves kopiju var atjaunot, ja ierīcē vēl nav dokumentu.',
    storage_full: 'Dokumentu glabātavā nav brīvas vietas.',
    input_too_large: 'Fails ir pārāk liels.',
    not_found: 'Dokuments vairs nav pieejams.',
  },
  recognition: {
    default: 'Neizdevās atpazīt dokumentu. Mēģiniet vēlreiz.',
    cancelled: 'Dokumenta atpazīšana atcelta.',
    offline: 'Nav savienojuma. Varat aizpildīt datus manuāli vai saglabāt skenējumu.',
    consent_required: 'Pirms atpazīšanas apstipriniet fotoattēlu nosūtīšanu OpenAI.',
    invalid_input: 'Dokumentam nav piemērotu fotoattēlu.',
    input_too_large: 'Dokuments ir pārāk liels atpazīšanai. Izmantojiet mazāk lapu.',
    source_changed: 'Dokuments atpazīšanas laikā mainījās. Mēģiniet vēlreiz.',
    duplicate_request: 'Šis dokuments nesen jau nosūtīts. Uzgaidiet un mēģiniet vēlreiz.',
    busy: 'Dokumenta atpazīšana jau notiek.',
    ai_disabled: 'AI atpazīšana ir izslēgta. Varat aizpildīt datus manuāli.',
    not_configured: 'AI atpazīšana nav konfigurēta. Sazinieties ar administratoru.',
    upstream_authentication: 'OpenAI noraidīja API atslēgu. Sazinieties ar administratoru.',
    insufficient_quota:
      'OpenAI kontam nepietiek kredīta vai ir sasniegts tēriņu limits. Sazinieties ar administratoru.',
    upstream_rate_limit: 'Pārsniegts OpenAI pieprasījumu limits. Uzgaidiet un mēģiniet vēlreiz.',
    test_limit: 'Sasniegts lietotnes AI atpazīšanas limits. Sazinieties ar administratoru.',
    timeout: 'AI atpazīšana neatbildēja laikus. Mēģiniet vēlreiz.',
  },
  pdf: { default: 'Neizdevās izveidot PDF. Mēģiniet vēlreiz.' },
  scan: { default: 'Darbību neizdevās pabeigt. Mēģiniet vēlreiz.' },
}

export function responseErrorCode(payload, status) {
  if (typeof payload?.error?.code === 'string') return payload.error.code
  if (status === 401) return 'unauthenticated'
  if (status === 419) return 'csrf_expired'
  if (status === 429) return 'rate_limit'
  if (status === 504) return 'timeout'
  if (payload == null && [502, 503].includes(status)) return 'network'
  return 'request_failed'
}

export function errorMessage(error, context, fallback) {
  const code = typeof error === 'string' ? error : error?.code
  const messages = contexts[context]
  if (Object.hasOwn(messages, code)) return messages[code]
  if (Object.hasOwn(common, code)) return common[code]
  if (['pdf', 'scan'].includes(context) && code) {
    const key = `${context}.errors.${code}`
    const translated = t(key)
    if (translated !== key) return translated
  }
  return fallback || messages.default
}

// Older Laravel versions of the app supplied localized field messages without codes.
const legacyFields = new Map([
  ['Darba e-pasts vai parole nav pareiza, vai konts ir deaktivizēts.', 'credentials_invalid'],
  ['Šī darba e-pasta adrese jau ir reģistrēta.', 'email_taken'],
  ['Ievadiet derīgu darba e-pasta adresi.', 'invalid_email'],
  ['Pašreizējā parole nav pareiza.', 'current_password_invalid'],
  ['Parolei jābūt vismaz 12 rakstzīmes garai.', 'password_weak'],
  ['Paroles nesakrīt.', 'confirmed'],
  ['Aizpildiet šo lauku.', 'required'],
])

export function authFailure(payload, status, action) {
  const code = responseErrorCode(payload, status)
  const errors = {}
  const fieldCodes = payload?.error?.fields
  for (const field of [
    'email',
    'invitation_code',
    'password',
    'password_confirmation',
    'firstName',
    'lastName',
    'current_password',
  ]) {
    let rule = fieldCodes?.[field]
    const legacy = payload?.errors?.[field]?.[0]
    if (rule == null && typeof legacy === 'string')
      rule = legacyFields.get(legacy) || 'invalid_value'
    if (rule === 'email_taken' && action !== 'register') rule = 'credentials_invalid'
    if (Object.hasOwn(fields, rule)) errors[field] = [fields[rule]]
  }
  if (code === 'credentials_invalid' && action === 'login') errors.email = [credentials]
  if (code === 'email_taken' && action === 'register') errors.email = [fields.email_taken]
  return new ApiError(
    code === 'email_taken' && action !== 'register' ? 'credentials_invalid' : code,
    status,
    Object.keys(errors).length ? errors : undefined,
  )
}

export class ApiError extends Error {
  constructor(code, status, fieldErrors) {
    super(errorMessage(code, 'auth'))
    this.code = code
    this.status = status
    this.fields = fieldErrors
  }
}
