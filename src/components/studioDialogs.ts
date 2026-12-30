import { lazyDialog } from '../composables/useLazyDialog'

// Share the loaded component across entry points, never a document or dialog instance.
export const ExampleGallery = lazyDialog(() => import('./ExampleGallery.vue'))
export const SourceDialog = lazyDialog(() => import('./SourceDialog.vue'))
