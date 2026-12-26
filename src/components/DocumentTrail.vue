<script setup lang="ts">
import { ArrowLeft, ChevronRight, X } from '@lucide/vue'

defineProps<{ steps: { title: string; label: string; available: boolean }[]; title: string; disabled: boolean }>()
defineEmits<{ back: [index:number]; dismiss: [] }>()
</script>

<template>
  <nav aria-label="子流程导航">
    <button type="button" class="back" :disabled="disabled || !steps.at(-1)?.available"
      :title="'返回「'+steps.at(-1)?.label+'」'" @click="$emit('back',steps.length-1)"><ArrowLeft :size="15"/>返回上级</button>
    <div class="trail">
      <div class="path">
        <template v-for="(step,i) in steps" :key="i">
          <button type="button" :disabled="disabled || !step.available" :title="step.title+' · '+step.label"
            @click="$emit('back',i)">{{ step.title }}<small v-if="step.available"> / {{ step.label }}</small></button>
          <ChevronRight :size="14" />
        </template>
        <strong aria-current="page" :title="title">{{ title }}</strong>
      </div>
    </div>
    <button type="button" class="done" title="保留当前页面，收起导航" :disabled="disabled" @click="$emit('dismiss')">
      <X :size="14"/>结束导航</button>
  </nav>
</template>

<style scoped>
nav, .path, .back, .done { display: flex; align-items: center; gap: 6px; }
nav { padding: 6px 18px; font-size: 13px; background: white; border-bottom: var(--line); color: var(--text-secondary); }
.back, .done, .path > * { flex: none; }
.trail { display: flex; flex: 1; overflow-x: auto; scrollbar-width: thin; margin: 0 10px; direction: rtl; }
.path { direction: ltr; margin-right: auto; }
button, strong { max-width: 290px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 6px 9px; }
strong { color: var(--text-primary); }
button { background: transparent; border: 0; border-radius: 7px; color: inherit; font: 550 13px var(--font-sans); }
small { font-size: 12px; }
button:hover:enabled, .back { background: #eef0ff; color: var(--primary-strong); }
.back:hover:enabled { background: #e0e4ff; }
button:disabled { cursor: default; opacity: .6; }
</style>
