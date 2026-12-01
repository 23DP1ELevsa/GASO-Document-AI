<script setup>
import { VMenu } from 'vuetify/components/VMenu'
import BlobImage from './BlobImage.vue'
import AppIcon from './AppIcon.vue'
import { documentTitle } from '../features/documents/presentation.js'
import { storageLabel } from '../features/storage/storageStatus.js'
import { t } from '../locales'
defineProps({ item: Object, disabled: Boolean, compact: Boolean })
defineEmits(['open', 'remove'])
</script>
<template>
  <article class="saved-document-card bordered-card" data-testid="document-card">
    <button
      class="saved-document-open"
      :disabled="disabled"
      @click="$emit('open', item)"
      :aria-label="'Apskatīt dokumentu: ' + documentTitle(item.document)"
    >
      <BlobImage v-if="item.cover" :blob="item.cover" alt="" />
      <span v-else class="document-cover-placeholder"><AppIcon name="file" /></span>
      <span class="saved-document-copy"
        ><strong>{{ documentTitle(item.document) }}</strong
        ><small
          >{{ t('grouping.types.' + (item.document.values.document_type || 'unknown')) }} ·
          {{ item.document.pageIds.length }} lapas</small
        ><span class="card-statuses"
          ><span class="status-chip" :class="{ 'status-success': item.confirmed }">{{
            item.confirmed ? 'Apstiprināts' : 'Jāpārbauda dati'
          }}</span
          ><span v-if="item.exported" class="status-chip status-success">PDF sagatavots</span></span
        ><small v-if="!compact && item.memberships.length"
          >Komplektā · {{ item.memberships.map((entry) => entry.name).join(', ') }}</small
        ><small>{{
          new Date(
            item.document.createdAt || item.document.savedAt || item.updatedAt,
          ).toLocaleDateString('lv-LV')
        }}</small
        ><small v-if="!compact">{{
          item.draftId
            ? storageLabel('sessions', item.draftId)
            : storageLabel('collections', item.collectionId)
        }}</small
        ><small v-if="!compact && item.confirmed && item.document.values.total_amount"
          >{{ item.document.values.total_amount }} {{ item.document.values.currency }}</small
        ></span
      >
      <AppIcon v-if="compact || !item.draftId" name="chevron" :size="18" />
    </button>
    <v-menu v-if="!compact && item.draftId">
      <template #activator="{ props }">
        <button
          v-bind="props"
          class="icon-button"
          :disabled="disabled"
          aria-label="Dokumenta darbības"
        >
          <AppIcon name="more" :size="20" />
        </button>
      </template>
      <v-card class="pa-2">
        <v-btn block variant="text" color="error" @click="$emit('remove', item.draftId)">
          Dzēst sesiju
        </v-btn>
      </v-card>
    </v-menu>
  </article>
</template>
<style>
.saved-document-card {
  display: flex;
  align-items: flex-start;
  min-width: 0;
  padding: 4px;
  border-radius: 8px;
  box-shadow: var(--shadow-card);
}
.saved-document-open {
  display: flex;
  align-items: center;
  gap: var(--space-12);
  text-align: left;
  padding: 8px;
  min-width: 0;
  flex: 1;
  min-height: 74px;
  color: inherit;
}
.saved-document-open > svg {
  flex: 0 0 auto;
  color: var(--muted);
}
.saved-document-open img,
.document-cover-placeholder {
  width: 48px;
  height: 64px;
  object-fit: cover;
  border-radius: 8px;
  flex-shrink: 0;
}
.document-cover-placeholder {
  display: grid;
  place-items: center;
  background: var(--blue-soft);
  color: var(--accent-text);
}
.saved-document-copy {
  display: grid;
  flex: 1;
  gap: 3px;
  min-width: 0;
}
.saved-document-copy strong {
  overflow-wrap: anywhere;
}
.saved-document-copy small {
  color: var(--muted);
}
.saved-document-copy .status-chip {
  width: fit-content;
}
.card-statuses {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>
