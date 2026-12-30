import { createApp } from 'vue'
import App from './App.vue'
import './styles/main.css'

// For dialogs mounted via v-if, close before removal so the browser can restore focus.
createApp(App).directive<HTMLDialogElement>('modal', {
  mounted: dialog => dialog.showModal(),
  beforeUnmount: dialog => dialog.close(),
}).mount('#app')
