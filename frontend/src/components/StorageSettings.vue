<script setup>
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { notify } from '../composables/useNotifications.js'
import { errorMessage } from '../features/apiErrors.js'
import { createBackup, restoreBackup } from '../features/storage/backup.js'
import { setSyncEnabled } from '../features/storage/queue.js'
import {
  cancelStorage,
  conflictingEntries,
  migrateLocal,
  pauseSync,
  resolveConflict,
  restoreFromServer,
  resumeSync,
  serverStorageEnabled,
  storageAction,
  storageConnection,
  syncEntries,
  syncNow,
  syncPaused,
  syncProgress,
} from '../features/storage/sync.js'

const modes = [
  {
    enabled: false,
    icon: 'phone',
    label: 'Tikai šajā ierīcē',
    detail: 'Turpmākās izmaiņas glabājas tikai šajā ierīcē.',
  },
  {
    enabled: true,
    icon: 'cloud',
    label: 'Sinhronizēt dokumentus',
    detail: 'Jaunie dokumenti un labojumi ir pieejami arī citās ierīcēs ar šo kontu.',
  },
]
const backupBusy = ref(false)
const backupInput = ref(null)
const expanded = ref(false)
const running = computed(() => Boolean(storageAction.value) || backupBusy.value)
const syncing = computed(() => ['sync', 'migration'].includes(storageAction.value))
const pending = computed(() =>
  syncEntries.value.some((entry) => ['pending', 'syncing', 'local'].includes(entry.status)),
)
const failed = computed(
  () =>
    syncEntries.value.some((entry) => entry.status === 'error') ||
    ['partial', 'interrupted'].includes(syncProgress.value?.phase) ||
    !['connected', 'unchecked'].includes(storageConnection.value),
)
const status = computed(() => {
  if (storageAction.value === 'restore') return 'Atjauno dokumentus…'
  if (!serverStorageEnabled.value) return 'Dokumenti tiek glabāti šajā ierīcē.'
  if (syncPaused.value) return 'Sinhronizācija apturēta.'
  if (syncing.value) return 'Notiek sinhronizācija…'
  if (conflictingEntries.value.length) return 'Izvēlieties, kuru dokumenta versiju paturēt.'
  if (failed.value) return 'Neizdevās sinhronizēt dokumentus.'
  if (pending.value) return 'Ir nesinhronizēti dokumenti.'
  if (syncProgress.value?.phase === 'done') return 'Sinhronizācija pabeigta.'
  return 'Sinhronizācija ieslēgta.'
})

function choose(enabled) {
  if (enabled === serverStorageEnabled.value) return
  if (enabled && !window.confirm('Vai sinhronizēt jaunos dokumentus un turpmākos labojumus?'))
    return
  try {
    setSyncEnabled(enabled)
    notify('success', enabled ? 'Sinhronizācija ieslēgta.' : 'Dokumenti paliek šajā ierīcē.')
  } catch {
    notify('error', 'Neizdevās saglabāt glabāšanas iestatījumu.')
  }
}

async function run(work, feedback, fallback) {
  try {
    const result = await work()
    if (feedback) await feedback(result)
  } catch (error) {
    if (error?.name === 'AbortError') notify('info', 'Darbība apturēta.')
    else notify('error', errorMessage(error, 'storage', fallback))
  }
}

function reportSync() {
  const phase = syncProgress.value?.phase
  if (phase === 'done') notify('success', 'Dokumentu sinhronizācija pabeigta.')
  else if (failed.value) notify('error', errorMessage(storageConnection.value, 'storage'))
  else if (conflictingEntries.value.length) notify('warning', status.value)
  else if (!pending.value) notify('info', 'Pašlaik nav izmaiņu, ko nosūtīt.')
}

function migrate() {
  if (window.confirm('Vai sinhronizēt šajā ierīcē jau saglabātos dokumentus?'))
    void run(migrateLocal, reportSync)
}

function resolve(entry, choice) {
  return run(() =>
    resolveConflict(entry, choice, ({ deleted }) =>
      window.confirm(
        choice === 'device'
          ? 'Vai paturēt ierīcē saglabāto dokumenta versiju?'
          : deleted
            ? 'Dokuments otrā ierīcē ir dzēsts. Vai dzēst arī šo kopiju?'
            : 'Vai aizstāt šo dokumentu ar sinhronizēto versiju?',
      ),
    ),
  )
}

async function backup() {
  backupBusy.value = true
  try {
    await run(
      async () => {
        const url = URL.createObjectURL(await createBackup())
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = 'gaso-dokumenti-' + new Date().toISOString().slice(0, 10) + '.gaso-backup'
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(url), 30_000)
      },
      () => notify('info', 'Rezerves kopijas lejupielāde pieprasīta.'),
      'Neizdevās izveidot rezerves kopiju.',
    )
  } finally {
    backupBusy.value = false
  }
}

async function importBackup(event) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  backupBusy.value = true
  try {
    await run(
      () => restoreBackup(file),
      () => notify('success', 'Rezerves kopija atjaunota.'),
      'Neizdevās atjaunot rezerves kopiju.',
    )
  } finally {
    backupBusy.value = false
  }
}
</script>

<template>
  <h2 class="settings-label">Datu glabāšana</h2>
  <section class="storage-settings" aria-label="Datu glabāšana">
    <div class="storage-modes" role="group" aria-label="Glabāšanas veids">
      <button
        v-for="mode in modes"
        :key="mode.label"
        class="storage-mode bordered-card"
        type="button"
        :aria-pressed="serverStorageEnabled === mode.enabled"
        :disabled="running"
        @click="choose(mode.enabled)"
      >
        <AppIcon :name="mode.icon" />
        <span
          ><strong>{{ mode.label }}</strong
          ><small>{{ mode.detail }}</small></span
        >
        <AppIcon
          :name="serverStorageEnabled === mode.enabled ? 'circleCheck' : 'circle'"
          :size="19"
        />
      </button>
    </div>
    <div class="storage-summary bordered-card">
      <p class="storage-status" role="status"><AppIcon name="sync" :size="19" />{{ status }}</p>
      <v-progress-linear
        v-if="syncing || storageAction === 'restore'"
        indeterminate
        color="primary"
        :aria-label="
          storageAction === 'restore' ? 'Atjaunošanas progress' : 'Sinhronizācijas progress'
        "
      />
      <v-btn
        v-if="serverStorageEnabled && !syncing"
        variant="tonal"
        block
        :disabled="running"
        @click="run(syncPaused ? resumeSync : syncNow, reportSync)"
      >
        {{ syncPaused ? 'Turpināt sinhronizāciju' : 'Sinhronizēt tagad' }}
      </v-btn>
      <v-btn
        v-if="syncing || storageAction === 'restore'"
        variant="text"
        @click="storageAction === 'restore' ? cancelStorage() : run(pauseSync)"
      >
        {{ storageAction === 'restore' ? 'Apturēt atjaunošanu' : 'Apturēt sinhronizāciju' }}
      </v-btn>
    </div>
    <section v-if="conflictingEntries.length" class="storage-summary bordered-card">
      <h3>Atšķirīgas dokumentu versijas</h3>
      <article v-for="(entry, index) in conflictingEntries" :key="entry.id">
        <p>{{ entry.kind === 'sessions' ? 'Dokuments' : 'Komplekts' }} {{ index + 1 }}</p>
        <v-btn
          variant="text"
          :disabled="running || !serverStorageEnabled"
          @click="resolve(entry, 'device')"
          >Paturēt ierīces versiju</v-btn
        >
        <v-btn variant="text" :disabled="running" @click="resolve(entry, 'server')"
          >Ielādēt sinhronizēto versiju</v-btn
        >
      </article>
    </section>
    <details class="storage-summary bordered-card" @toggle="expanded = $event.target.open">
      <summary>Dokumentu kopijas un atjaunošana</summary>
      <div v-if="expanded" class="storage-actions">
        <v-btn
          v-if="serverStorageEnabled"
          variant="text"
          block
          :disabled="running || syncPaused"
          @click="migrate"
          >Sinhronizēt esošos dokumentus</v-btn
        >
        <v-btn
          variant="text"
          block
          :disabled="running"
          @click="
            run(restoreFromServer, (count) =>
              notify(
                count ? 'success' : 'info',
                count ? 'Dokumenti atjaunoti.' : 'Nav jaunu dokumentu atjaunošanai.',
              ),
            )
          "
        >
          Atjaunot sinhronizētos dokumentus
        </v-btn>
        <v-btn variant="text" block :disabled="running" @click="backup"
          >Lejupielādēt rezerves kopiju</v-btn
        >
        <v-btn variant="text" block :disabled="running" @click="backupInput.click()"
          >Atvērt rezerves kopiju</v-btn
        >
        <input ref="backupInput" hidden type="file" accept=".gaso-backup" @change="importBackup" />
      </div>
    </details>
  </section>
</template>

<style scoped>
.storage-settings,
.storage-modes,
.storage-summary,
.storage-actions {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.storage-mode {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px;
  text-align: left;
  min-height: 64px;
}
.storage-mode[aria-pressed='true'] {
  background: var(--blue-soft);
  border-color: rgb(var(--v-theme-primary));
}
.storage-mode small {
  display: block;
  color: var(--muted);
  font-size: 0.8125rem;
}
.storage-mode svg,
.storage-status svg {
  color: var(--accent-text);
  flex-shrink: 0;
}
.storage-summary {
  padding: 12px;
}
.storage-status {
  display: flex;
  align-items: center;
  gap: 8px;
}
.storage-summary summary {
  align-content: center;
  min-height: 48px;
  cursor: pointer;
  font-weight: 700;
}
</style>
