<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { CloudDownload, CloudUpload, Info, LoaderCircle } from '@lucide/vue'
import type { DavConfig } from '../composables/useDavConfig'
import AutoUploadSwitch from './AutoUploadSwitch.vue'

const props = defineProps<{ config: DavConfig; active: boolean }>()
const { link, status, warning, hasKey, hasSettings, busy, available, review, transfer, setOption, dismiss } = props.config
const include = ref(false)
const waiting = computed(() => busy.value === 'upload' || busy.value === 'download')
const last = computed(() => link.value.last && new Date(link.value.last.at).toLocaleString('zh-CN', { month: 'numeric',
  day: 'numeric', hour: '2-digit', minute: '2-digit' }))
const back = ref<HTMLButtonElement>()
watch(review, value => {
  if (value) {
    include.value = value.useKey
    back.value?.focus()
  }
}, { flush: 'post' })
watch(() => props.active, active => { if (!active) dismiss() })
onBeforeUnmount(dismiss)
</script>

<template>
  <section class="config-panel" aria-label="系统配置同步" @keydown.esc="review && ($event.preventDefault(), dismiss())">
    <template v-if="!review">
      <AutoUploadSwitch label="自动上传系统配置" :enabled="link.automatic" :disabled="waiting"
        @change="setOption('automatic', $event)">
        模型服务、系统提示词和新建偏好。{{ link.automatic ? '连接时核对，改动后自动同步。' : '仅对当前账号和目录生效。' }}
      </AutoUploadSwitch>
      <div class="actions">
        <button type="button" :disabled="!!busy || !available" @click="transfer('upload')"><CloudUpload :size="15" />上传系统配置</button>
        <button type="button" :disabled="!!busy || !available" @click="transfer('download')"><CloudDownload :size="15" />下载系统配置</button>
        <label><input type="checkbox" :disabled="waiting" :checked="link.includeKey"
          @change="setOption('includeKey', !link.includeKey)" />包含模型密钥</label>
      </div>
      <p class="privacy"><Info :size="13" />仅上传已在本机记住的密钥。内置密码只能遮挡明文，能读取文件的人可还原。</p>
      <p v-if="link.includeKey && !hasKey" class="attention">本机没有已记住的密钥。可在「AI 助手」中勾选「在此设备记住密钥」。</p>
      <p v-if="busy || status || hasSettings" :class="{ attention: warning && !busy }" role="status">
        <template v-if="busy"><LoaderCircle :size="13" class="spinning" />正在{{ busy === 'auto' ? '核对' : busy === 'upload' ? '上传' : '下载' }}系统配置…</template>
        <template v-else>{{ status || (last ? '上次同步' : '云端已有配置，可以下载到本机') }}
          <span v-if="last && !warning"> · {{ last }}</span>
        </template>
      </p>
    </template>
    <template v-else>
      <strong>{{ review.action === 'upload' ? '用本机配置覆盖云端？' : '将云端配置应用到本机？' }}</strong>
      <p class="destination">{{ review.base ? review.model + ' · ' + review.base : '未配置模型服务' }}</p>
      <p>{{ review.customPrompt ? '自定义提示词' : '默认提示词' }} · 新建文档默认{{ review.createInCloud ? '同步' : '保存在本机' }}</p>
      <template v-if="review.action === 'download'">
        <label v-if="review.hasKey"><input v-model="include" type="checkbox" />在此浏览器记住云端密钥，后续同步包含模型密钥</label>
        <p v-if="review.changeService" class="attention">将更换模型服务并清除本机旧密钥，请确认上方地址可信。</p>
        <p v-else-if="review.hasKey && include">云端密钥将替换本机密钥。请只在个人设备上使用。</p>
        <p v-else>同一接口保留本机密钥。下载不会更改 WebDAV 登录信息。</p>
      </template>
      <p v-else-if="review.removeKey" class="attention">这次上传会移除云端配置中已有的模型密钥。</p>
      <p v-else>{{ review.hasKey ? '包含模型密钥，能读取文件的人可还原。' : '不含模型密钥。' }}已同步的文档不受影响。</p>
      <div class="actions confirm">
        <button ref="back" type="button" @click="dismiss">取消</button>
        <button type="button" class="primary" @click="transfer(review.action, { ...review, useKey: include })">
          {{ review.action === 'upload' ? '确认覆盖云端' : '确认下载并应用' }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.config-panel { display: grid; gap: 9px; margin-bottom: 14px; padding-bottom: 14px; border-bottom: 1px solid var(--border); }
.actions, button, label, p { display: flex; align-items: center; gap: 7px; }
button { border: 1px solid var(--border-strong); color: var(--text-secondary); font: 550 12.5px var(--font-sans);
  background: var(--surface); border-radius: 8px; padding: 7px 11px; cursor: pointer; }
button:hover:enabled { color: var(--primary-strong); background: var(--surface-hover); }
button:disabled { opacity: .55; cursor: default; }
.automatic { border: none; padding: 0; font-size: 13px; }
.automatic:hover:enabled { background: transparent; }
label { font-size: 12px; color: var(--text-secondary); cursor: pointer; }
input { margin: 0; width: 15px; height: 15px; accent-color: var(--primary-strong); }
.actions label { margin-left: auto; }
p { margin: 0; color: #087556; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
p span, .privacy { color: var(--text-muted); }
.privacy svg { flex: none; }
.attention { color: #924b03; }
.destination { color: var(--text-secondary); }
.confirm { justify-content: flex-end; }
.primary { color: white; background: var(--primary-strong); border-color: var(--primary-strong); }
.primary:hover:enabled { background: #413fc5; color: white; }
</style>
