<script setup lang="ts">
import { ref } from 'vue'
import { ArrowRight, GitBranch } from '@lucide/vue'
import { outcomes, type BranchPath } from '../utils/flowReview'

defineProps<{ paths: BranchPath[] }>()
defineEmits<{ locate: [id: string] }>()
const visible = ref(12)
</script>

<template>
  <section aria-label="核对分支走向">
    <header><GitBranch :size="15" aria-hidden="true" />分支走向<small>点击步骤可回到画布定位</small></header>
    <div class="routes">
      <template v-for="(path, i) in paths.slice(0, visible)" :key="i">
        <button v-if="path.from !== paths[i - 1]?.from" type="button" class="decision" @click="$emit('locate', path.from)">
          {{ path.name }}
        </button>
        <div class="route">
          <strong :class="{ yes: outcomes.通过.test(path.condition), no: outcomes.驳回.test(path.condition) }">
            {{ path.condition }}
          </strong>
          <div class="steps">
            <span v-for="(step, j) in path.steps" :key="j">
              <ArrowRight v-if="j" :size="13" aria-hidden="true" />
              <button type="button" @click="$emit('locate', step.id)">{{ step.name }}</button>
            </span>
            <span v-if="path.via">
              <small>若「{{ path.via.condition }}」{{ path.via.id === path.from ? '则返回' : '则前往' }}</small>
              <button type="button" @click="$emit('locate', path.via.id)">{{ path.via.name }}</button>
            </span>
            <small v-else-if="path.continues">… 后续见画布</small>
          </div>
        </div>
      </template>
      <button v-if="paths.length > visible" type="button" class="more" @click="visible += 12">
        查看更多分支（剩余 {{ paths.length - visible }} 条）
      </button>
    </div>
  </section>
</template>

<style scoped>
section { min-width: 0; font-size: 13px; }
header, .steps, .steps span { display: flex; align-items: center; gap: 5px; }
header, .decision { font-weight: 600; }
header svg, .more { color: var(--primary-strong); }
small { font-size: 12px; font-weight: 400; color: var(--text-muted); }
header small { margin-left: auto; }
.routes { margin-top: 10px; padding: 6px 12px 10px; background: var(--surface-soft); border-radius: 10px; max-height: 38dvh; overflow: auto; }
.route { display: flex; align-items: baseline; gap: 7px; padding: 5px 0; }
strong { color: #4338ca; background: #e0e7ff; padding: 3px 9px; border-radius: 6px; max-width: 35%; overflow-wrap: anywhere; font-size: 12px; flex: none; }
.yes { color: #047857; background: #d1fae5; }
.no { color: #be123c; background: #ffe4e6; }
.steps { flex-wrap: wrap; flex: 1; min-width: 0; color: #94a3b8; }
.steps span { max-width: 100%; overflow-wrap: anywhere; }
.steps svg { flex: none; }
button { background: transparent; color: var(--text-secondary); cursor: pointer; font: inherit; text-align: left; overflow-wrap: anywhere; padding: 4px 6px; border: none; border-radius: 5px; }
.decision { display: block; color: var(--text-primary); margin: 3px 0; }
button:hover, button:focus-visible { color: var(--primary-strong); background: #e0e7ff; text-decoration: underline; }
</style>
