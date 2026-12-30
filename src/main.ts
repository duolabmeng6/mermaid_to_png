import { createApp } from 'vue'
import App from './App.vue'
import './styles/main.css'

// For dialogs mounted via v-if, close before removal so the browser can restore focus.
createApp(App).directive<HTMLDialogElement>('modal', {
  mounted: dialog => dialog.showModal(),
  // Replacing a step can remove the focused button. Follow only when the
  // browser lost focus, never when the user already moved somewhere else.
  updated(dialog) {
    if (dialog.open && document.activeElement === document.body)
      dialog.querySelector<HTMLElement>('[data-step-focus]:enabled')?.focus({ preventScroll: true })
  },
  beforeUnmount: dialog => dialog.close(),
}).mount('#app')
