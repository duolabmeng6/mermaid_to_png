<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  ChevronRight, CircleAlert, Cloud, CloudUpload, Eye, EyeOff, FolderOpen, Link2Off, LoaderCircle,
  Monitor, Server, ShieldCheck, Split,
} from '@lucide/vue'
import type { DavSync } from '../composables/useDavSync'
import type { DavConnection } from '../utils/webDav'
import { sameAddress } from '../utils/davCredentials'
import StorageBadge from './StorageBadge.vue'
import type { SettingsDestination } from './SystemSettings.vue'

const props = defineProps<{ sync: DavSync; disabled: boolean; active: boolean; canLink: boolean; hasLinks: boolean }>()
const emit = defineEmits<{ navigate: [action: SettingsDestination]; connected: [] }>()
const { directory, connection, connected, active: doc, online, busy, link, conflict, stateOf, setAutomatic } = props.sync
const { profile, saving, restoring, warning } = directory
const initial = connection.value ?? profile.value
const login = reactive<DavConnection>({ base: initial?.base ?? '', username: initial?.username ?? '', password: '' })
const remembered = computed(() => !!profile.value?.credential && sameAddress(profile.value, connection.value ?? login))
const remember = ref(!!profile.value && sameAddress(profile.value, login))
const rememberPassword = ref(remembered.value)
const connecting = ref(false)
const pending = computed(() => connecting.value || restoring.value || saving.value)
const visible = ref(false)
const origin = window.location.protocol === 'file:' ? 'null' : window.location.origin
const address = computed(() => connection.value ? new URL(connection.value.base) : undefined)
const blocked = computed(() => props.disabled || busy.value)
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ S' : 'Ctrl S'
let controller: AbortController | undefined

function forgetPassword() {
  if (remembered.value) directory.forget()
  rememberPassword.value = false
}
function updateAddress() {
  if (remember.value) return
  rememberPassword.value = false
  directory.forget(true)
}
function updatePassword() {
  if (rememberPassword.value) remember.value = true
  else forgetPassword()
}
function clearPassword() {
  login.password = ''
  visible.value = false
  warning.value = ''
}
function editAddress() {
  clearPassword()
  if (profile.value?.credential) rememberPassword.value = remembered.value
}
function cancel() {
  controller?.abort()
  connecting.value = false
  visible.value = false
}
watch(() => props.active, active => { if (!active) cancel() })
watch(remembered, value => { rememberPassword.value = value })
onBeforeUnmount(cancel)
async function connect() {
  if (pending.value || !online.value) return
  connecting.value = true
  visible.value = false
  controller = new AbortController()
  const { signal } = controller
  try {
    await directory.connect(login, signal, rememberPassword.value ? 'password' : remember.value ? 'address' : 'none')
    login.password = ''
    if (!warning.value) emit('connected')
  } catch (e) {
    if (!signal.aborted) warning.value = e instanceof Error ? e.message : '连接失败，请重试。'
  } finally {
    if (!signal.aborted) connecting.value = false
  }
}
function disconnect() {
  const session = connection.value
  if (session) {
    login.base = session.base
    login.username = session.username
    remember.value = sameAddress(profile.value, session)
    rememberPassword.value = remembered.value
  }
  clearPassword()
  directory.disconnect()
}
</script>

<template>
  <form class="dav-settings" novalidate @submit.prevent="!connection && connect()">
    <div class="fields">
      <template v-if="!connection">
        <div class="explain">
          <Monitor :size="17" />
          <div>
            <strong v-if="directory.expired.value">登录已失效，请重新连接</strong>
            <strong v-else>{{ hasLinks ? '重新连接原来的账号和目录' : '默认只保存在本地' }}</strong>
            <p>{{ hasLinks ? '连接后会检查已关联的文档。开启了自动上传的文档会继续同步本机修改。' :
              '连接后可以浏览远端文件。只有主动关联或从远端打开编辑的文档会同步。' }}</p>
          </div>
        </div>
        <label>WebDAV 文件夹地址
          <input v-model="login.base" type="url" autocomplete="off" spellcheck="false" :disabled="pending"
            required placeholder="https://example.com/dav/" @input="editAddress" />
        </label>
        <div class="pair">
          <label>用户名
            <input v-model="login.username" autocomplete="off" spellcheck="false" :disabled="pending"
              placeholder="匿名访问可留空" @input="editAddress" />
          </label>
          <div class="pass">
            <label for="dav-password">应用密码</label>
            <input id="dav-password" v-model="login.password" :type="visible ? 'text' : 'password'" autocomplete="off"
              spellcheck="false" :disabled="pending" :placeholder="remembered ? '已记住，留空使用原密码' : '输入应用密码'" @input="warning = ''" />
            <button type="button" class="quiet eye" :aria-label="visible ? '隐藏密码' : '显示密码'" :disabled="pending"
              @click="visible = !visible"><EyeOff v-if="visible" :size="16" /><Eye v-else :size="16" /></button>
          </div>
        </div>
        <div class="preferences">
          <label class="check"><input v-model="remember" type="checkbox" :disabled="pending" @change="updateAddress" />记住地址和用户名</label>
          <label class="check"><input v-model="rememberPassword" type="checkbox" :disabled="pending" @change="updatePassword" />记住密码并自动连接</label>
          <button v-if="remembered" type="button" class="quiet forget" :disabled="pending" @click="forgetPassword">忘记密码</button>
        </div>
        <div class="privacy"><ShieldCheck :size="15" />
          <span v-if="restoring">正在使用此浏览器保存的密码连接…</span>
          <span v-else-if="remembered && profile?.paused">已暂停自动连接。点击「连接 WebDAV」即可恢复。</span>
          <span v-else-if="rememberPassword">连接成功后在此浏览器加密保存。本站脚本可以使用密码，请只在个人设备开启。</span>
          <span v-else>密码只在当前页面使用，刷新后需重新连接。</span>
        </div>
        <details>
          <summary>服务器需要哪些设置？</summary>
          <p v-if="origin === 'null'">本地文件的来源通常是 null。请使用可信的同源网页或本机静态服务，避免向所有 null 来源开放。</p>
          <p v-else>允许跨域来源 {{ origin }} 和 OPTIONS 预检。</p>
          <p>允许 PROPFIND、GET、PUT、DELETE 和 Authorization、Depth、Content-Type、If-Match、If-None-Match 请求头。同步需要强 ETag 和条件写入，请向浏览器公开 ETag 响应头。</p>
        </details>
      </template>
      <template v-else-if="address">
        <div class="server">
          <span class="server-icon"><Server :size="19" /></span>
          <div>
            <strong :title="address.host">{{ address.host }}</strong>
            <p :title="connection.base">{{ connection.username || '匿名访问' }} · {{ address.pathname }}</p>
          </div>
          <button type="button" :disabled="sync.uploading.value || saving" @click="disconnect">断开连接</button>
        </div>
        <div v-if="connection.password" class="memory">
          <ShieldCheck :size="17" />
          <div>
            <strong>{{ remembered ? '已记住密码' : '仅本次连接' }}</strong>
            <small>{{ remembered ? '刷新或下次打开时自动连接。断开后暂停自动连接。' : '记住后自动连接，本站脚本可使用密码。仅在个人设备开启。' }}</small>
          </div>
          <button v-if="remembered" type="button" :disabled="saving" @click="forgetPassword">忘记密码</button>
          <button v-else type="button" :disabled="saving" @click="directory.remember(connection, 'password')">记住密码</button>
        </div>
        <h4>当前文档</h4>
        <div class="document">
          <div class="identity">
            <strong :title="doc?.title">{{ doc?.title }}</strong>
            <StorageBadge :state="stateOf(doc)" compact />
          </div>
          <template v-if="link">
            <p class="filename" :title="link.name">远端文件　{{ link.name }}</p>
            <p v-if="!connected" class="warning">当前账号或目录与这份文档不匹配。请断开连接，再连接原来的 WebDAV 目录。</p>
            <p v-else-if="conflict" class="warning">两端都有修改。同步已暂停，请比较版本。</p>
            <button type="button" class="automatic" role="switch" :aria-checked="link.auto"
              aria-label="自动上传" :disabled="blocked || !!conflict || !connected" @click="setAutomatic(!link.auto)">
              <span>自动上传<small>只对本机的这份文档生效，停止编辑 3 秒后上传。</small></span>
              <span class="track" aria-hidden="true"></span>
            </button>
          </template>
          <p v-else>{{ canLink ? '关联后，在另一台电脑的远端列表中选择「打开编辑」即可接着修改。' :
            '请先确认本地文档已保存，再关联到 WebDAV。' }}</p>
        </div>
        <p class="shortcut">按 <kbd>{{ shortcut }}</kbd> 保存到本地，并同步已关联的文档。</p>
      </template>
      <p v-if="warning" class="warning" role="alert"><CircleAlert :size="15" />{{ warning }}</p>
      <p v-else-if="!online" class="warning">网络已断开。本地文档仍可编辑。</p>
    </div>
    <footer v-if="!connection">
      <button v-if="pending" type="button" @click="restoring ? disconnect() : cancel()">取消连接</button>
      <button v-else-if="link" type="button" class="quiet unlink" :disabled="blocked" @click="emit('navigate', 'unlink')">
        <Link2Off :size="14" />解除关联
      </button>
      <button type="submit" class="primary" :disabled="pending || !online || !login.base.trim()">
        <LoaderCircle v-if="pending" :size="15" class="spinning" /><Cloud v-else :size="16" />
        {{ pending ? '正在连接…' : '连接 WebDAV' }}
      </button>
    </footer>
    <footer v-else>
      <button v-if="link" type="button" class="quiet unlink" :disabled="blocked" @click="emit('navigate', 'unlink')">
        <Link2Off :size="14" />解除关联
      </button>
      <button type="button" :class="{ primary: link && !conflict }" @click="emit('navigate', 'dav')">
        <FolderOpen :size="15" />打开远端文档<ChevronRight :size="14" />
      </button>
      <button v-if="!link && canLink" type="button" class="primary" :disabled="blocked || !online" @click="emit('navigate', 'bind')">
        <CloudUpload :size="15" />关联当前文档
      </button>
      <button v-if="conflict" type="button" class="primary" :disabled="blocked || !online" @click="emit('navigate', 'compare')">
        <Split :size="15" />比较两个版本
      </button>
    </footer>
  </form>
</template>

<style scoped>
.dav-settings { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.fields { padding: 22px 26px; overflow: auto; overscroll-behavior: contain; }
p, .privacy, small { font-size: 12px; font-weight: 400; line-height: 1.7; color: var(--text-muted); margin: 5px 0 0; }
button, footer, .check, .privacy, .server, .identity, .warning, .explain { display: flex; align-items: center; gap: 8px; }
button {
  font: 550 12.5px var(--font-sans); color: var(--text-secondary); background: var(--surface); border-radius: 8px;
  border: 1px solid var(--border-strong); min-height: 36px; padding: 6px 14px; cursor: pointer; flex: none;
}
button:hover:enabled { background: var(--surface-hover); color: var(--primary-strong); }
button:disabled { opacity: .55; cursor: default; }
.quiet { background: none; border-color: transparent; }
.explain, .server { padding: 15px 16px; background: var(--surface-soft); border-radius: 12px; gap: 11px; margin-bottom: 23px; }
.explain { align-items: flex-start; }
.explain svg { color: var(--primary-strong); flex: none; margin-top: 2px; }
label, .pass { display: grid; gap: 8px; font-weight: 600; }
input { min-width: 0; width: 100%; height: 39px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: 8px; color: var(--text-primary); font: 13px var(--font-sans); }
input::placeholder { color: #7a8297; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 18px 0; }
.pass { position: relative; }
.pass input { padding-right: 40px; }
.eye { padding: 0 7px; min-height: 31px; position: absolute; right: 4px; bottom: 4px; }
.check { width: fit-content; font-weight: 500; color: var(--text-secondary); cursor: pointer; }
.check input { width: 15px; height: 15px; margin: 0; accent-color: var(--primary-strong); }
.preferences, .memory { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.preferences { min-height: 26px; }
.forget { padding: 2px 6px; min-height: 26px; margin-left: auto; color: var(--primary-strong); }
.privacy { margin: 8px 0 16px; }
.memory { margin: -9px 0 22px; flex-wrap: nowrap; gap: 9px; }
.memory svg, .privacy svg { flex: none; color: #087556; }
.memory small { margin-top: 2px; }
.memory button { margin-left: auto; min-height: 31px; padding: 4px 10px; font-size: 12px; }
details { font-size: 12px; color: var(--text-muted); border-top: 1px solid var(--border); padding-top: 14px; }
summary { cursor: pointer; color: var(--text-secondary); }
.server div { min-width: 0; flex: 1; }
.server-icon { color: #087556; background: #def6ec; padding: 10px; display: flex; border-radius: 10px; }
.server strong, .server p, .identity strong, .filename { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.server strong { font-size: 14px; }
.server p { margin: 2px 0 0; }
.server button { min-height: 31px; padding: 4px 10px; font-size: 12px; }
h4 { font-size: 13px; margin: 0 0 11px; }
.document { padding: 16px; border-radius: 12px; border: 1px solid var(--border); }
.identity { justify-content: space-between; }
.identity strong { font-size: 14px; }
.automatic {
  width: 100%; padding: 16px 0 0; margin: 15px 0 0; border: none; border-top: 1px solid var(--border);
  border-radius: 0; text-align: left; justify-content: space-between; color: var(--text-primary); font-size: 13px;
}
.automatic:hover:enabled { background: transparent; }
small { display: block; }
.track { flex: none; padding: 3px; width: 35px; height: 20px; border-radius: 12px; background: #bcc5d5; }
.track::before { display: block; content: ''; border-radius: 50%; width: 14px; height: 14px; background: white; box-shadow: 0 1px 4px #18274424; }
[aria-checked=true] .track { background: var(--primary-strong); }
[aria-checked=true] .track::before { transform: translateX(15px); }
.shortcut { margin-top: 17px; }
kbd { font: 550 11px var(--font-sans); padding: 2px 5px; border: 1px solid var(--border); border-radius: 5px; }
.warning { border-radius: 8px; background: #fff4e6; color: #924b03; padding: 9px 11px; margin-top: 12px; overflow-wrap: anywhere; }
.warning svg { flex: none; }
footer { border-top: 1px solid var(--border); padding: 16px 26px; margin-top: auto; gap: 9px; justify-content: flex-end; }
.unlink { margin-right: auto; padding-inline: 5px; }
.primary { color: white; background: var(--primary-strong); border-color: var(--primary-strong); }
.primary:hover:enabled { color: white; background: #413fc5; }
</style>
