export interface AiSettings {
  base: string
  apiKey: string
  model: string
  remember: boolean
  stream: boolean
}

export const aiProviders = [
  { name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-v4-flash' },
  { name: '小米 MiMo', base: 'https://api.xiaomimimo.com/v1', model: 'mimo-v2.6-flash' },
  { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  { name: '本机 Ollama', base: 'http://localhost:11434/v1', model: '' },
] as const

export const AI_SETTINGS_KEY = 'mermaid-image-studio:assistant:v1'
const TAB_KEY = AI_SETTINGS_KEY + ':tab'

// Some providers list speech and embedding models before their chat models.
export function preferredModel(models: string[], current: string) {
  if (models.includes(current)) return current
  const text = models.filter(id => !/(?:^|[-_.:/])(tts|asr|embeddings?|whisper|rerank|image|audio|moderation|realtime)(?:$|[-_.:/])/i.test(id))
  return text.find(id => /(?:chat|flash|gpt-4)/i.test(id)) ?? text[0] ?? ''
}

export function defaultAiSettings(): AiSettings {
  const { base, model } = aiProviders[0]
  return { base, model, apiKey: '', remember: false, stream: true }
}

export function apiBase(value: string) {
  let url: URL
  try { url = new URL(value.trim()) }
  catch { throw new Error('请输入完整的接口地址，例如 https://api.xiaomimimo.com/v1') }
  const local = ['localhost', '[::1]'].includes(url.hostname) || /^127\./.test(url.hostname) && /^\d+(\.\d+){3}$/.test(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('远程接口请使用 HTTPS。本机服务可使用 http://localhost 或 http://127.0.0.1。')
  }
  if (url.username || url.password || url.search || url.hash || /[?#\s\\]/.test(value.trim())) {
    throw new Error('请填写不带账号、参数或片段的接口地址，密钥单独填写。')
  }
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/i, '')
}

export function needsApiKey(base: string) {
  return aiProviders.slice(0, 3).some(provider => new URL(provider.base).hostname === new URL(base).hostname)
}

export function validateAiSettings(input: AiSettings, requireModel = true, requireKey = true) {
  const base = apiBase(input.base)
  const apiKey = input.apiKey.trim()
  const model = input.model.trim()
  if (requireKey && needsApiKey(base) && !apiKey) throw new Error('请填写此服务的 API 密钥。')
  if (apiKey && !/^[!-~]+$/.test(apiKey)) throw new Error('密钥中不能包含空格、换行或非英文字符。')
  if (requireModel && !model) throw new Error('请从列表选择模型，或手动填写模型名称。')
  if (model.length > 256 || /[\r\n]/.test(model)) throw new Error('请检查模型名称。')
  return { base, apiKey, model, stream: input.stream, remember: !!apiKey && input.remember }
}

// Keep settings outside the document library, exported JSON and recovery snapshots.
// A revision binds a tab-only key to the service it was entered for.
export function readAiSettings(): AiSettings | null {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_SETTINGS_KEY) ?? 'null')
    if (!saved) return null
    const { base, model, stream, revision, remember } = saved
    if (typeof revision !== 'string' || typeof base !== 'string' || typeof model !== 'string') return null
    let apiKey = ''
    if (remember === true) apiKey = saved.apiKey
    else {
      const tab = JSON.parse(sessionStorage.getItem(TAB_KEY) ?? 'null')
      if (tab?.revision === revision && tab?.base === base) apiKey = tab.apiKey
    }
    return { base: apiBase(base), model, apiKey: typeof apiKey === 'string' ? apiKey : '', stream: stream !== false, remember: remember === true }
  } catch { return null }
}

// A configuration downloaded without a key stays inactive until the user supplies it.
export function saveAiSettings(settings: AiSettings | null, mode: 'save' | 'restore' = 'save') {
  const value = settings && validateAiSettings(settings, true, mode === 'save')
  try {
    if (!value) localStorage.removeItem(AI_SETTINGS_KEY)
    else {
      const { apiKey, ...options } = value
      const revision = crypto.randomUUID()
      const local = JSON.stringify({ ...options, revision, ...(value.remember && { apiKey }) })
      if (apiKey && !value.remember) {
        const previous = sessionStorage.getItem(TAB_KEY)
        sessionStorage.setItem(TAB_KEY, JSON.stringify({ revision, base: value.base, apiKey }))
        try { localStorage.setItem(AI_SETTINGS_KEY, local) }
        catch (error) {
          if (previous === null) sessionStorage.removeItem(TAB_KEY)
          else sessionStorage.setItem(TAB_KEY, previous)
          throw error
        }
        return value
      }
      localStorage.setItem(AI_SETTINGS_KEY, local)
    }
    sessionStorage.removeItem(TAB_KEY)
    return value
  } catch { throw new Error('浏览器无法保存设置。请检查本站存储权限和剩余空间。') }
}
