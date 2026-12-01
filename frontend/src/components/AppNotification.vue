<script setup>
import AppIcon from './AppIcon.vue'
import { dismissNotification, notification } from '../composables/useNotifications.js'

const titles = {
  success: 'Izdevās',
  error: 'Darbība neizdevās',
  warning: 'Uzmanību',
  info: 'Informācija',
}
const icons = { success: 'circleCheck', error: 'error', warning: 'warning', info: 'info' }
function deactivate(element) {
  element.inert = true
  element.setAttribute('aria-hidden', 'true')
}

function runAction(item) {
  dismissNotification(item.id)
  item.action.run()
}
</script>

<template>
  <div class="notification-slot">
    <Transition name="notification" mode="out-in" @before-leave="deactivate">
      <article
        v-if="notification"
        :key="notification.id"
        class="app-notification"
        :class="notification.type"
      >
        <AppIcon :name="icons[notification.type]" :size="21" />
        <div :role="['error', 'warning'].includes(notification.type) ? 'alert' : 'status'">
          <strong>{{ notification.title || titles[notification.type] }}</strong>
          <p>{{ notification.description }}</p>
          <v-btn v-if="notification.action" variant="text" @click="runAction(notification)">
            {{ notification.action.label }}
          </v-btn>
        </div>
        <button class="icon-button" aria-label="Aizvērt paziņojumu" @click="dismissNotification()">
          <AppIcon name="close" :size="18" />
        </button>
      </article>
    </Transition>
  </div>
</template>

<style scoped>
.notification-slot {
  position: relative;
  z-index: 19;
  flex-shrink: 0;
  padding-inline: var(--gutter-left) var(--gutter-right);
  pointer-events: none;
}
.app-notification {
  --tone: var(--accent-text);
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px;
  padding: 8px 4px 8px 12px;
  margin-block: 4px;
  background: rgb(var(--v-theme-surface));
  border: 1px solid var(--border);
  border-inline-start: 4px solid var(--tone);
  box-shadow: var(--shadow-card);
  border-radius: 8px;
  overflow-wrap: anywhere;
}
.app-notification > svg {
  margin-top: 5px;
  color: var(--tone);
}
.app-notification p {
  font-size: 0.875rem;
}
.app-notification :is(button, .v-btn) {
  pointer-events: auto;
}
.app-notification.success {
  --tone: var(--green-text);
}
.app-notification.error {
  --tone: rgb(var(--v-theme-error));
}
.app-notification.warning {
  --tone: rgb(var(--v-theme-warning));
}
.notification-enter-active,
.notification-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}
.notification-enter-from,
.notification-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
.notification-leave-active {
  position: absolute;
  inset-inline: var(--gutter-left) var(--gutter-right);
}
@media (prefers-reduced-motion: reduce) {
  .notification-enter-active,
  .notification-leave-active {
    transition: none;
  }
}
</style>
