<script setup>
import { computed, reactive, ref } from 'vue'
import { VAvatar, VForm, VTextField } from 'vuetify/components'
import PageHeading from '../components/PageHeading.vue'
import { account } from '../features/auth/scope.js'
import { accountAction, logoutAccount } from '../features/auth/session.js'
import { useScanSession } from '../features/scanning/useScanSession.js'
import { notify } from '../composables/useNotifications.js'
import { errorMessage } from '../features/apiErrors.js'
import { errorCode } from '../features/scanning/errors.js'

const user = account.value
const session = useScanSession()
const initials = [user.firstName, user.lastName]
  .map((name) => [...name][0]?.toLocaleUpperCase('lv'))
  .join('')
const form = reactive({ current_password: '', password: '', password_confirmation: '' })
const errors = ref({})
const action = ref('')
const busy = computed(() => Boolean(action.value))

async function run(name, work) {
  if (busy.value) return
  action.value = name
  errors.value = {}
  try {
    await work()
  } catch (error) {
    errors.value = error.fields || {}
    notify('error', errorMessage(error, 'auth'))
  } finally {
    action.value = ''
  }
}

const password = () =>
  run('password', async () => {
    await accountAction('password', { method: 'PUT', data: form })
    for (const field of Object.keys(form)) form[field] = ''
    notify('success', 'Parole mainīta.')
  })

const logout = () =>
  run('logout', async () => {
    if (session.busy.value) {
      notify('warning', 'Pagaidiet, līdz pašreizējā dokumenta darbība ir pabeigta.')
      return
    }
    if (session.dirty.value) {
      try {
        await session.save()
      } catch (error) {
        notify('error', errorMessage(errorCode(error), 'scan'), { sticky: true })
        return
      }
    }
    await logoutAccount()
  })
</script>

<template>
  <section class="profile">
    <PageHeading title="Mans profils" />
    <v-card variant="outlined" class="pa-4 mb-4">
      <div class="profile-identity">
        <v-avatar color="primary" size="52" aria-hidden="true">{{ initials }}</v-avatar>
        <div>
          <h2>{{ user.firstName }} {{ user.lastName }}</h2>
          <p>{{ user.email }}</p>
        </div>
      </div>
    </v-card>
    <v-card variant="outlined" class="pa-4 mb-4">
      <h2 class="mb-4">Mainīt paroli</h2>
      <v-form novalidate @submit.prevent="password">
        <v-text-field
          v-model="form.current_password"
          label="Pašreizējā parole"
          type="password"
          autocomplete="current-password"
          :error-messages="errors.current_password"
          required
        />
        <v-text-field
          v-model="form.password"
          label="Jaunā parole"
          type="password"
          autocomplete="new-password"
          :error-messages="errors.password"
          required
        />
        <v-text-field
          v-model="form.password_confirmation"
          label="Jaunās paroles apstiprinājums"
          type="password"
          autocomplete="new-password"
          required
        />
        <v-btn type="submit" color="primary" :disabled="busy" :loading="action === 'password'"
          >Mainīt paroli</v-btn
        >
      </v-form>
    </v-card>
    <div class="profile-actions">
      <v-btn color="primary" :disabled="busy" :loading="action === 'logout'" @click="logout"
        >Izrakstīties</v-btn
      >
    </div>
  </section>
</template>

<style scoped>
.profile {
  max-width: 40rem;
  margin-inline: auto;
}
.profile-identity,
.profile-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}
.profile-identity > div {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
