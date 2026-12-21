import { AI_SETTINGS_KEY, readAiSettings, saveAiSettings, validateAiSettings, type AiSettings } from './aiConnection'
import { AI_PROMPT_KEY, DEFAULT_SYSTEM_PROMPT, promptError, readSystemPrompt, saveSystemPrompt } from './aiPrompt'
import { fromBase64, toBase64 } from './base64'
import { DAV_DEFAULTS_KEY, readDavDefaults, saveDavDefault } from './davCredentials'

// An allowlist, never a copy of browser storage. Credentials for WebDAV itself,
// tab-only API keys, documents and chat history must stay out of this file.
export interface SystemConfig {
  assistant: { base: string; model: string; stream: boolean; apiKey?: string } | null
  prompt: string | null
  createInCloud: boolean
}

export function systemConfig(ai: AiSettings | null, prompt: string, createInCloud: boolean, includeKey: boolean): SystemConfig {
  return {
    assistant: ai && {
      base: ai.base, model: ai.model, stream: ai.stream,
      ...(includeKey && ai.remember && ai.apiKey ? { apiKey: ai.apiKey } : {}),
    },
    prompt: prompt === DEFAULT_SYSTEM_PROMPT ? null : prompt,
    createInCloud,
  }
}

function validated(input: SystemConfig) {
  const { assistant, prompt, createInCloud } = input
  if (typeof createInCloud !== 'boolean' || prompt !== null && (typeof prompt !== 'string' || promptError(prompt))) {
    throw new Error('系统配置格式不正确。')
  }
  let ai: AiSettings | null = null
  if (assistant !== null) {
    const { base, model, stream, apiKey = '' } = assistant
    if (typeof base !== 'string' || base.length > 2048 || typeof model !== 'string' ||
        typeof stream !== 'boolean' || typeof apiKey !== 'string' || apiKey.length > 4096) {
      throw new Error('模型配置格式或长度不正确。')
    }
    ai = validateAiSettings({ base, model, stream, apiKey, remember: !!apiKey }, true, false)
    if (ai.base !== base || ai.model !== model || ai.apiKey !== apiKey) throw new Error('请检查模型配置。')
  }
  return systemConfig(ai, prompt ?? DEFAULT_SYSTEM_PROMPT, createInCloud, true)
}

// Public to every copy of the web app, including offline HTML. This only
// conceals plaintext. Anyone with file access can read or replace the contents.
const format = 'mermaid-studio-settings-v1'
const builtIn = 'IPXCTK7YY33-QtLlYApSGbg_zw04d7iv'
const encoder = new TextEncoder()
const importKey = () => crypto.subtle.importKey('raw', encoder.encode(builtIn), 'AES-GCM', false, ['encrypt', 'decrypt'])
const algorithm = (iv: Uint8Array<ArrayBuffer>) => ({ name: 'AES-GCM', iv, additionalData: encoder.encode(format) })

export async function encodeSettings(config: SystemConfig) {
  const bytes = encoder.encode(JSON.stringify(validated(config)))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(algorithm(iv), await importKey(), bytes)
  return JSON.stringify({ format, iv: toBase64(iv), data: toBase64(new Uint8Array(encrypted)) })
}

export async function decodeSettings(source: string) {
  try {
    const item = JSON.parse(source)
    if (item.format !== format || typeof item.iv !== 'string' || typeof item.data !== 'string') throw new Error()
    const iv = fromBase64(item.iv, 12).slice()
    const bytes = fromBase64(item.data, 68 * 1024).slice()
    if (iv.length !== 12 || bytes.length < 16) throw new Error()
    const plain = await crypto.subtle.decrypt(algorithm(iv), await importKey(), bytes)
    return validated(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain)))
  } catch { throw new Error('无法读取云端系统配置。文件可能已损坏或版本不兼容，未覆盖任何配置。') }
}

export function restoredAssistant(remote: SystemConfig['assistant'], current: AiSettings | null, includeKey: boolean): AiSettings | null {
  if (!remote) return null
  // Never reuse a local key with another endpoint, even on the same host.
  const previous = current?.base === remote.base ? current : null
  const incoming = includeKey && remote.apiKey
  return { ...remote, apiKey: incoming || previous?.apiKey || '', remember: !!incoming || !!previous?.remember }
}

export function applySystemConfig(config: SystemConfig, includeKey: boolean) {
  const { assistant, prompt, createInCloud } = validated(config)
  const current = readAiSettings()
  const next = restoredAssistant(assistant, current, includeKey)
  const before = [DAV_DEFAULTS_KEY, AI_PROMPT_KEY, AI_SETTINGS_KEY].map(key => [key, localStorage.getItem(key)] as const)
  try {
    if (createInCloud !== readDavDefaults().createInCloud) saveDavDefault('createInCloud', createInCloud)
    if ((prompt ?? DEFAULT_SYSTEM_PROMPT) !== readSystemPrompt()) saveSystemPrompt(prompt ?? DEFAULT_SYSTEM_PROMPT)
    // Changing only the prompt or a document preference shouldn't reset other tabs' credentials.
    if (!current || !next ? current !== next : current.base !== next.base || current.model !== next.model ||
        current.stream !== next.stream || current.apiKey !== next.apiKey || current.remember !== next.remember) {
      saveAiSettings(next, 'restore')
    }
  } catch {
    for (const [key, old] of before.reverse()) {
      if (localStorage.getItem(key) === old) continue
      if (old === null) localStorage.removeItem(key)
      else localStorage.setItem(key, old)
    }
    throw new Error('浏览器无法保存系统配置，请检查本站存储权限和剩余空间。')
  }
}
