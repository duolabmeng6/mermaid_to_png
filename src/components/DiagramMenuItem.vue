<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{ icon?: Component; symbol?: string; danger?: boolean }>()
</script>

<template>
  <button type="button" role="menuitem" class="diagram-context-menu__item"
    :class="{ 'diagram-context-menu__item--danger': danger }">
    <component v-if="icon" :is="icon" :size="15" aria-hidden="true" />
    <span v-else-if="symbol" aria-hidden="true">{{ symbol }}</span>
    <slot />
  </button>
</template>
