<script setup>
import { nextTick, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import AuthField from '../components/AuthField.vue'
import PageHeading from '../components/PageHeading.vue'
import { notify } from '../composables/useNotifications.js'
import { errorMessage } from '../features/apiErrors.js'
import {
  characterCount,
  passwordMaximum,
  passwordMinimum,
  phpTrim,
} from '../features/auth/passwordPolicy.js'
import { accountAction } from '../features/auth/session.js'

const router = useRouter()
const form = reactive({ current_password: '', password: '', password_confirmation: '' })
const errors = ref({})
const busy = ref(false)
const formElement = ref(null)
const required = 'Aizpildiet šo lauku.'
const tooLong = `Lauks drīkst saturēt ne vairāk kā ${passwordMaximum} rakstzīmes.`
const fields = [
  { name: 'current_password', label: 'Pašreizējā parole', autocomplete: 'current-password' },
  { name: 'password', label: 'Jaunā parole', autocomplete: 'new-password' },
  { name: 'password_confirmation', label: 'Atkārtot jauno paroli', autocomplete: 'new-password' },
]

function goBack() {
  if (router.options.history.state.back === '/profile') router.back()
  else return router.replace({ name: 'profile' })
}
defineExpose({ goBack, backDisabled: busy })

function validation(values) {
  const invalid = {}
  const length = characterCount(values.password)
  if (!phpTrim(values.current_password)) invalid.current_password = [required]
  else if (characterCount(values.current_password) > passwordMaximum)
    invalid.current_password = [tooLong]
  if (!phpTrim(values.password)) invalid.password = [required]
  else if (length < passwordMinimum)
    invalid.password = [`Parolei jābūt vismaz ${passwordMinimum} rakstzīmes garai.`]
  else if (length > passwordMaximum) invalid.password = [tooLong]
  if (!values.password_confirmation) invalid.password_confirmation = [required]
  else if (values.password !== values.password_confirmation)
    invalid.password_confirmation = ['Paroles nesakrīt.']
  return invalid
}

function clearError(name) {
  delete errors.value[name]
  if (name === 'password') delete errors.value.password_confirmation
}

async function focusInvalid() {
  await nextTick()
  formElement.value?.querySelector('input[aria-invalid="true"]')?.focus()
}

async function submit(event) {
  if (busy.value) return
  const values = Object.fromEntries(new FormData(event.currentTarget))
  Object.assign(form, values)
  errors.value = validation(values)
  if (Object.keys(errors.value).length) return focusInvalid()
  busy.value = true
  try {
    await accountAction('password', { method: 'PUT', data: values })
    for (const { name } of fields) form[name] = ''
    if (router.currentRoute.value.name === 'profile-password')
      await router.replace({ name: 'profile' })
    notify('success', 'Parole veiksmīgi mainīta.')
  } catch (error) {
    errors.value = error.fields || {}
    await focusInvalid()
    notify('error', errors.value.current_password?.[0] || errorMessage(error, 'auth'))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="password-screen">
    <PageHeading title="Mainīt paroli" />
    <form ref="formElement" class="password-form" novalidate @submit.prevent="submit">
      <AuthField
        v-for="field in fields"
        :key="field.name"
        v-model="form[field.name]"
        :name="field.name"
        :label="field.label"
        :autocomplete="field.autocomplete"
        :description="
          field.name === 'password'
            ? `No ${passwordMinimum} līdz ${passwordMaximum} rakstzīmēm. Abām jaunajām parolēm jāsakrīt.`
            : ''
        "
        :errors="errors[field.name]"
        :readonly="busy"
        type="password"
        icon="lock"
        autocapitalize="none"
        :spellcheck="false"
        @update:model-value="clearError(field.name)"
      />
      <button class="password-submit" type="submit" :disabled="busy" :aria-busy="busy">
        {{ busy ? 'Saglabā…' : 'Saglabāt jauno paroli' }}
      </button>
    </form>
  </section>
</template>

<style scoped>
.password-screen {
  max-width: 430px;
  margin-inline: auto;
}
.password-form {
  display: grid;
  gap: var(--space-16);
}
.password-submit {
  min-height: 54px;
  width: 100%;
  margin-block-start: var(--space-8);
  padding: var(--space-8) var(--space-16);
  border-radius: 14px;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  box-shadow: var(--shadow-cta);
  font-weight: 800;
}
.password-submit:hover:not(:disabled) {
  filter: brightness(0.92);
}
.password-submit:disabled {
  opacity: 0.8;
}
</style>
