<script setup>
import { computed } from 'vue'
import { VDialog } from 'vuetify/components/VDialog'

const props = defineProps({
  installed: Object,
  release: Object,
  phase: String,
  busy: Boolean,
  received: Number,
  feedback: String,
  cancelling: Boolean,
})
const emit = defineEmits(['later', 'download', 'cancel'])
const formatter = new Intl.NumberFormat('lv-LV', { maximumFractionDigits: 1 })
function size(bytes) {
  if (bytes >= 1024 ** 2) return formatter.format(bytes / 1024 ** 2) + ' MB'
  if (bytes >= 1024) return formatter.format(bytes / 1024) + ' KB'
  return formatter.format(bytes) + ' B'
}
const progress = computed(() =>
  Math.min(100, Math.floor((100 * props.received) / props.release.size)),
)
const changes = computed(() =>
  props.release.changelog
    .split(/\r?\n/)
    .map((text) => text.trim())
    .filter(Boolean),
)
const phaseText = {
  ready: 'Atjauninājuma fails lejupielādēts.',
  verifying: 'Tiek pārbaudīts atjauninājuma fails…',
  permission: 'Atļaujiet instalēšanu no šī avota Android iestatījumos.',
  installing: 'Apstipriniet atjauninājuma instalēšanu Android logā.',
}
</script>

<template>
  <v-dialog
    :model-value="true"
    :persistent="busy"
    :close-on-back="false"
    aria-labelledby="android-update-title"
    max-width="460"
    @update:model-value="(open) => !open && emit('later')"
  >
    <v-card class="app-dialog android-update-dialog">
      <h2 id="android-update-title">Pieejams atjauninājums</h2>
      <dl class="update-versions">
        <div>
          <dt>Pašreizējā versija</dt>
          <dd>{{ installed?.versionName || '—' }}</dd>
        </div>
        <div>
          <dt>Jaunā versija</dt>
          <dd>{{ release.versionName }}</dd>
        </div>
        <div>
          <dt>Atjauninājuma izmērs</dt>
          <dd>{{ size(release.size) }}</dd>
        </div>
      </dl>
      <section>
        <h3>Kas jauns?</h3>
        <ul class="update-changelog">
          <li v-for="(change, index) in changes" :key="index">{{ change }}</li>
        </ul>
      </section>
      <div v-if="phase === 'downloading'" class="update-progress">
        <div>
          <span>{{ size(received) }} / {{ size(release.size) }}</span>
          <strong>{{ progress }}%</strong>
        </div>
        <v-progress-linear
          :model-value="progress"
          color="primary"
          height="8"
          rounded
          aria-label="Atjauninājuma lejupielāde"
        />
      </div>
      <p v-else-if="phaseText[phase]" role="status">{{ phaseText[phase] }}</p>
      <p v-if="feedback" role="status">{{ feedback }}</p>
      <v-btn v-if="!busy" color="primary" size="large" block @click="emit('download')">
        {{ feedback ? 'Mēģināt vēlreiz' : 'Atjaunināt lietotni' }}
      </v-btn>
      <v-btn v-if="!busy" variant="text" block @click="emit('later')">Vēlāk</v-btn>
      <v-btn
        v-if="phase === 'downloading'"
        variant="tonal"
        :loading="cancelling"
        block
        @click="emit('cancel')"
        >Atcelt lejupielādi</v-btn
      >
    </v-card>
  </v-dialog>
</template>

<style scoped>
.android-update-dialog {
  padding: clamp(16px, 5vw, 24px);
  overflow: auto;
}
.update-versions {
  border-radius: var(--radius-control);
  padding: var(--space-12);
  background: var(--soft);
}
.update-versions div,
.update-progress div {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-4) var(--space-12);
}
.update-versions dt {
  color: var(--muted);
}
.update-versions dd {
  font-weight: 700;
}
.update-changelog {
  padding-inline-start: 1.25rem;
  margin-block-start: var(--space-8);
  max-height: 24dvh;
  overflow: auto;
  overflow-wrap: anywhere;
}
.update-progress {
  display: grid;
  gap: var(--space-8);
}
</style>
