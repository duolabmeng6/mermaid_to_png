<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  ChevronRight, CircleAlert, Cloud, CloudOff, CloudUpload, Eye, EyeOff, FolderOpen, Link2Off, LoaderCircle, RefreshCw,
  Monitor, Server, ShieldCheck, Split, UserRound,
} from '@lucide/vue'
import type { DavSync } from '../composables/useDavSync'
import type { DavConfig } from '../composables/useDavConfig'
import DavConfigPanel from './DavConfigPanel.vue'
import type { DavConnection } from '../utils/webDav'
import { sameAddress } from '../utils/davCredentials'
import StorageBadge from './StorageBadge.vue'
import AutoUploadSwitch from './AutoUploadSwitch.vue'
import DavAddress from './DavAddress.vue'
import type { SettingsDestination } from './SystemSettings.vue'

const props = defineProps<{ sync: DavSync; configSync: DavConfig; disabled: boolean; active: boolean; canLink: boolean; hasLinks: boolean }>()
const emit = defineEmits<{ navigate: [action: SettingsDestination]; connected: [] }>()
const { directory, connection, connected, active: doc, online, busy, link, conflict, stateOf, setAutomatic } = props.sync
const { profile, defaults, saving, restoring, warning, retrying, retryText, retryReason, canRequest } = directory
const initial = connection.value ?? profile.value
const login = reactive<DavConnection>({ base: initial?.base ?? '', username: initial?.username ?? '', password: '' })
const remembered = computed(() => !!profile.value?.credential && sameAddress(profile.value, connection.value ?? login))
const remember = ref(profile.value ? sameAddress(profile.value, login) : defaults.value.rememberLogin)
const rememberPassword = ref(profile.value ? remembered.value : remember.value)
const connecting = ref(false)
const pending = computed(() => connecting.value || restoring.value || saving.value || retrying.value)
const visible = ref(false)
const origin = window.location.protocol === 'file:' ? 'null' : window.location.origin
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
      <div v-if="retrying" class="explain recovery">
        <CloudOff :size="18" />
        <div>
          <strong>{{ retryText }}</strong>
          <p>{{ online ? retryReason : '网络已断开。本地文档可继续编辑。' }}</p>
        </div>
        <button v-if="connection" type="button" :disabled="!canRequest" @click="directory.retryNow">
          <RefreshCw :size="14" :class="{ spinning: restoring }" />立即重连
        </button>
      </div>
      <template v-if="!connection">
        <div v-if="!retrying" class="explain">
          <Monitor :size="17" />
          <div>
            <strong v-if="directory.expired.value">登录已失效，请重新连接</strong>
            <strong v-else>{{ hasLinks ? '重新连接原来的账号和目录' : '连接后自动同步' }}</strong>
            <p>{{ hasLinks ? '连接后会检查已关联的文档。开启了自动上传的文档会继续同步本机修改。' :
              '从云端打开或关联的文档会自动同步。其他本地文档不会上传。' }}</p>
          </div>
        </div>
        <div v-if="profile && (restoring || retrying)" class="saved-address">
          <strong>WebDAV 文件夹地址</strong>
          <DavAddress :address="profile.base" />
        </div>
        <label v-else>WebDAV 文件夹地址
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
          <span v-if="retrying">正在使用本机保存的登录信息。暂停重连后可修改设置。</span>
          <span v-else-if="restoring">正在使用此浏览器保存的登录信息连接…</span>
          <span v-else-if="remembered && profile?.paused">已暂停自动连接。点击「连接 WebDAV」即可恢复。</span>
          <span v-else-if="rememberPassword">在本机加密保存，刷新后自动连接。本站脚本可使用密码，共用电脑请取消勾选。</span>
          <span v-else>密码只在当前页面使用，刷新后需重新连接。</span>
        </div>
        <details>
          <summary>第一次连接？查看三步指引</summary>
          <ol>
            <li>在支持 WebDAV 的网盘或 NAS 中启用 WebDAV，新建专用文件夹，复制它的 HTTPS 地址。</li>
            <li>填写服务提供的用户名和应用密码，点击「连接 WebDAV」。共用电脑请取消记住密码。</li>
            <li>确认保存当前文档。另一台电脑连接同一目录，在远端文件列表点「打开编辑」。</li>
          </ol>
          <p>没有网盘也可以继续本地编辑，在「管理文档」中导出全部文档备份。</p>
        </details>
        <details>
          <summary>服务器需要哪些设置？</summary>
          <p v-if="origin === 'null'">本地文件的来源通常是 null。请使用可信的同源网页或本机静态服务，避免向所有 null 来源开放。</p>
          <p v-else>允许跨域来源 {{ origin }} 和 OPTIONS 预检。</p>
          <p>允许 PROPFIND、GET、PUT、DELETE 和 Authorization、Depth、Content-Type、If-Match、If-None-Match 请求头。同步需要强 ETag 和条件写入，请向浏览器公开 ETag 响应头。</p>
        </details>
      </template>
      <template v-else>
        <div class="server">
          <div class="server-title">
            <Server :size="16" /><strong>WebDAV 文件夹地址</strong>
            <UserRound :size="14" /><span :title="connection.username">{{ connection.username || '匿名访问' }}</span>
          </div>
          <DavAddress :address="connection.base" />
          <div class="memory">
            <ShieldCheck :size="16" />
            <div>
              <strong>{{ remembered ? (connection.password ? '已记住密码' : '已开启自动连接') : '仅本次连接' }}</strong>
              <small>{{ remembered ? '配置已保存在此浏览器，刷新或重开后自动连接。' :
                connection.password ? '记住后自动连接，本站脚本可使用密码。仅在个人设备开启。' : '此目录无需密码，可以在下次打开时自动连接。' }}</small>
            </div>
            <button v-if="remembered" type="button" class="quiet" :disabled="saving" @click="forgetPassword">{{ connection.password ? '忘记密码' : '关闭自动连接' }}</button>
            <button v-else type="button" class="quiet" :disabled="saving || retrying" @click="directory.remember(connection, 'password')">{{ connection.password ? '记住密码' : '开启自动连接' }}</button>
            <button type="button" :disabled="sync.uploading.value || saving" @click="disconnect">断开连接</button>
          </div>
        </div>
        <DavConfigPanel :config="configSync" :active="active" />
        <AutoUploadSwitch label="新建文档默认同步" class="creation" :enabled="defaults.createInCloud"
          :disabled="saving" @change="directory.setCreateInCloud">
          {{ defaults.createInCloud ? '新建和 AI 另存默认同步。离线时先保存到本地，重连原目录后上传。创建时可取消。' :
            '新建文档默认只存本地。可在创建时勾选「同时保存至云端」。' }}
        </AutoUploadSwitch>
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
            <AutoUploadSwitch :enabled="link.auto" :disabled="blocked || !!conflict || !connected" @change="setAutomatic">
              {{ link.auto ? (retrying || !online ? '恢复连接后会同步本机的最新修改。' : '停止编辑 3 秒后上传，也可按 ' + shortcut + ' 立即同步。') :
                '本机的这份文档已切换为手动同步。按 ' + shortcut + ' 上传修改。' }}
            </AutoUploadSwitch>
          </template>
          <p v-else-if="doc?.uploadReceipt" class="warning">
            {{ sync.error.value || '已上传「' + doc.uploadReceipt.name + '」。连接原目录后会核对文件，确认一致才会继续同步。' }}
          </p>
          <p v-else-if="doc?.pendingUpload" class="warning">
            {{ !connected ? '当前目录或账号与创建时不同。请连接原目录，或取消待上传后再选择其他目录。'
              : sync.error.value || '这份文档已保存在本地，连接恢复后将自动上传最新内容。' }}
          </p>
          <p v-else>{{ canLink ? '点「保存至云端」或在这里关联当前文档，后续修改会自动同步。' :
            '请先确认本地文档已保存，再关联到 WebDAV。' }}</p>
        </div>
        <p v-if="!link && !doc?.pendingUpload && !retrying" class="shortcut">按 <kbd>{{ shortcut }}</kbd> 保存到本地，并同步已关联的文档。</p>
      </template>
      <p v-if="warning && !retrying" class="warning" role="alert"><CircleAlert :size="15" />{{ warning }}</p>
      <p v-else-if="!online && !retrying" class="warning">网络已断开。本地文档仍可编辑。</p>
    </div>
    <footer v-if="!connection && retrying">
      <button type="button" @click="disconnect">暂停重连</button>
      <button type="button" class="primary" :disabled="!canRequest" @click="directory.retryNow">
        <RefreshCw :size="15" :class="{ spinning: restoring }" />立即重连
      </button>
    </footer>
    <footer v-else-if="!connection">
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
      <button v-if="doc?.pendingUpload" type="button" :disabled="blocked" @click="sync.cancelUpload(doc.id)">{{ doc.uploadReceipt ? '取消核对，保留两端文件' : '取消待上传' }}</button>
      <button v-else-if="!link && canLink" type="button" class="primary" :disabled="blocked || !canRequest" @click="emit('navigate', 'bind')">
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
button, footer, .check, .privacy, .server-title, .identity, .warning, .explain { display: flex; align-items: center; gap: 8px; }
button {
  font: 550 12.5px var(--font-sans); color: var(--text-secondary); background: var(--surface); border-radius: 8px;
  border: 1px solid var(--border-strong); min-height: 36px; padding: 6px 14px; cursor: pointer; flex: none;
}
button:hover:enabled { background: var(--surface-hover); color: var(--primary-strong); }
button:disabled { opacity: .55; cursor: default; }
.quiet { background: none; border-color: transparent; }
.explain, .server { padding: 14px 16px; background: var(--surface-soft); border-radius: 12px; gap: 10px; }
.explain { align-items: flex-start; margin-bottom: 23px; }
.explain svg { color: var(--primary-strong); flex: none; margin-top: 2px; }
.recovery { align-items: center; padding: 9px 16px; background: #fff6e9; color: #92400e; margin-bottom: 12px; }
.recovery svg, .recovery p { color: inherit; }
.recovery strong { font-variant-numeric: tabular-nums; }
.recovery p { margin: 3px 0 0; }
.recovery button { margin-left: auto; }
.fields:has(.server) { padding-block: 16px; }
.fields:has(.server):has(.recovery, .warning) { padding-block: 9px; }
.fields:has(.recovery, .warning) .server { margin-bottom: 10px; padding-block: 9px; gap: 6px; }
.fields:has(.recovery, .warning) .creation { padding-bottom: 9px; margin-bottom: 9px; }
label, .pass, .saved-address { display: grid; gap: 8px; font-weight: 600; }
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
.memory { flex-wrap: nowrap; gap: 8px; }
.memory svg, .privacy svg { flex: none; color: #087556; }
.memory small { margin-top: 2px; }
.memory button { min-height: 31px; padding: 4px 10px; font-size: 12px; }
.memory .quiet { margin-left: auto; }
details { font-size: 12px; color: var(--text-muted); border-top: 1px solid var(--border); padding-top: 14px; }
summary { cursor: pointer; color: var(--text-secondary); }
.server { display: grid; grid-template-columns: minmax(0, 1fr); margin-bottom: 16px; }
.server-title svg { flex: none; color: var(--primary-strong); }
.server-title strong { flex: none; }
.server-title svg:last-of-type { margin-left: auto; color: var(--text-muted); }
.server-title span { color: var(--text-secondary); font-size: 12px; max-width: 55%; }
.server-title span, .identity strong, .filename { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
h4 { font-size: 13px; margin: 0 0 9px; }
.document { padding: 12px 16px; border-radius: 12px; border: 1px solid var(--border); }
.identity { justify-content: space-between; }
.identity strong { font-size: 14px; }
.automatic { padding: 12px 0 0; margin: 12px 0 0; border: none; border-top: 1px solid var(--border); border-radius: 0; font-size: 13px; }
.automatic:hover:enabled { background: transparent; }
.creation { padding: 0 0 14px; margin: 0 0 14px; border-top: 0; border-bottom: 1px solid var(--border); }
small { display: block; }
.shortcut { margin-top: 17px; }
kbd { font: 550 11px var(--font-sans); padding: 2px 5px; border: 1px solid var(--border); border-radius: 5px; }
.warning { border-radius: 8px; background: #fff4e6; color: #924b03; padding: 9px 11px; margin-top: 12px; overflow-wrap: anywhere; }
.warning svg { flex: none; }
footer { border-top: 1px solid var(--border); padding: 16px 26px; margin-top: auto; gap: 9px; justify-content: flex-end; }
.unlink { margin-right: auto; padding-inline: 5px; }
.primary { color: white; background: var(--primary-strong); border-color: var(--primary-strong); }
.primary:hover:enabled { color: white; background: #413fc5; }
</style>
