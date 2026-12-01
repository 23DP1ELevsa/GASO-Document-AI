<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import PageHeading from '../components/PageHeading.vue'
import { account } from '../features/auth/scope.js'
import { logoutAccount } from '../features/auth/session.js'
import { scanBusy, scanDirty } from '../features/scanning/scanActivity.js'
import { notify } from '../composables/useNotifications.js'
import { errorMessage } from '../features/apiErrors.js'
import { errorCode } from '../features/scanning/errors.js'

const user = account
const initials = computed(() =>
  [user.value?.firstName, user.value?.lastName]
    .map((name) => Array.from(name || '')[0]?.toLocaleUpperCase('lv'))
    .join(''),
)
const confirmation = ref(null)
const busy = ref(false)

function cancelLogout() {
  if (!busy.value) confirmation.value?.close()
}

function handleDeviceBack(event) {
  if (!confirmation.value?.open) return
  event.preventDefault()
  cancelLogout()
}

onMounted(() => window.addEventListener('gaso:back', handleDeviceBack))
onUnmounted(() => window.removeEventListener('gaso:back', handleDeviceBack))

async function logout() {
  if (busy.value) return
  if (scanBusy.value) {
    cancelLogout()
    notify('warning', 'Pagaidiet, līdz pašreizējā dokumenta darbība ir pabeigta.')
    return
  }
  busy.value = true
  try {
    if (scanDirty.value) {
      try {
        const { useScanSession } = await import('../features/scanning/useScanSession.js')
        await useScanSession().save()
      } catch (error) {
        confirmation.value?.close()
        notify('error', errorMessage(errorCode(error), 'scan'), { sticky: true })
        return
      }
    }
    await logoutAccount()
  } catch (error) {
    confirmation.value?.close()
    notify('error', errorMessage(error, 'auth'))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="user" class="profile">
    <PageHeading title="Mans profils" />
    <div class="identity">
      <div class="avatar" aria-hidden="true">{{ initials }}</div>
      <div class="identity-text">
        <p class="account-label">GASO darba konts</p>
        <h2>{{ user.firstName }} {{ user.lastName }}</h2>
        <p class="account-email">{{ user.email }}</p>
      </div>
    </div>

    <section class="account-settings" aria-labelledby="account-settings-title">
      <h2 id="account-settings-title">Konta iestatījumi</h2>
      <RouterLink class="settings-row" :to="{ name: 'profile-password' }">
        <span class="settings-icon"><AppIcon name="lock" :size="21" /></span>
        <span>
          <strong>Mainīt paroli</strong>
          <span class="settings-description">Atjaunināt konta paroli</span>
        </span>
        <AppIcon name="chevron" :size="20" class="settings-arrow" />
      </RouterLink>
    </section>

    <button class="sign-out" type="button" @click="confirmation.showModal()">
      <AppIcon name="logout" :size="20" />
      Izrakstīties
    </button>

    <dialog
      ref="confirmation"
      class="sign-out-dialog"
      aria-labelledby="sign-out-title"
      @cancel.prevent="cancelLogout"
    >
      <h2 id="sign-out-title">Vai vēlaties izrakstīties?</h2>
      <div class="dialog-actions">
        <button type="button" autofocus :disabled="busy" @click="cancelLogout">Atcelt</button>
        <button type="button" class="confirm" :disabled="busy" :aria-busy="busy" @click="logout">
          Izrakstīties
        </button>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.profile {
  width: 100%;
  padding-block-end: var(--space-16);
}
.identity,
.settings-row {
  display: flex;
  align-items: center;
  gap: var(--space-12);
  border: 1px solid var(--border);
  border-radius: 16px;
  background: rgb(var(--v-theme-surface));
}
.identity {
  padding: var(--space-16);
  background: linear-gradient(120deg, var(--blue-soft), rgb(var(--v-theme-surface)) 85%);
}
.avatar,
.settings-icon {
  display: grid;
  place-items: center;
  flex: none;
  color: var(--accent-text);
  background: var(--blue-soft);
}
.avatar {
  width: 58px;
  height: 58px;
  border-radius: 18px;
  border: 1px solid var(--border);
  font-size: 1.25rem;
  font-weight: 800;
}
.identity-text {
  min-width: 0;
  overflow-wrap: anywhere;
}
.identity h2 {
  margin-block: 4px;
  font-size: 1.125rem;
  line-height: 1.3;
}
.account-label {
  font-size: var(--text-small);
  font-weight: 750;
  color: var(--accent-text);
}
.account-email,
.settings-description,
.settings-arrow {
  color: var(--muted);
}
.account-email,
.settings-description {
  font-size: var(--text-small);
}
.account-settings {
  margin-block: var(--space-24);
}
.account-settings h2 {
  margin-block-end: var(--space-8);
  font-size: 1rem;
}
.settings-row {
  padding: var(--space-12);
  color: inherit;
  text-decoration: none;
}
.settings-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
}
.settings-description {
  display: block;
}
.settings-arrow {
  margin-inline-start: auto;
  flex: none;
}
.settings-row:hover {
  background: var(--soft);
}
.sign-out,
.dialog-actions button {
  min-height: 48px;
  padding: var(--space-8) var(--space-12);
  border-radius: 12px;
  font-weight: 750;
}
.sign-out {
  display: inline-flex;
  align-items: center;
  gap: var(--space-8);
}
.sign-out,
.dialog-actions .confirm {
  color: rgb(var(--v-theme-error));
  background: rgba(var(--v-theme-error), 0.1);
}
.sign-out-dialog {
  position: fixed;
  inset: 0;
  width: min(384px, calc(100% - var(--gutter-left) - var(--gutter-right)));
  margin: auto;
  padding: var(--space-24);
  border: 1px solid var(--border);
  border-radius: var(--radius-dialog);
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
  box-shadow: var(--shadow-card);
}
.sign-out-dialog::backdrop {
  background: rgb(0 0 0 / 48%);
}
.sign-out-dialog h2 {
  font-size: 1.25rem;
}
.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-8);
  margin-block-start: var(--space-16);
}
</style>
