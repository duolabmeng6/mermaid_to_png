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

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export type ModelMessage = ChatMessage | {
  role: 'user'
  content: [{ type: 'text'; text: string }, { type: 'image_url'; image_url: { url: string } }]
}

function responseError(status: number) {
  if (status === 401 || status === 403) return '密钥无效或没有使用权限，请检查密钥和服务权限。'
  if (status === 429) return '请求过于频繁或额度不足，请稍后重试或检查余额。'
  if (status === 404) return '找不到接口或模型，请检查接口地址和模型名称。'
  if (status === 400 || status === 422) return '服务拒绝了请求，请检查模型、输入长度或关闭流式回复。'
  if (status >= 500) return '模型服务暂时不可用，请稍后再试。'
  return '请求失败，请检查服务配置。'
}

async function request<T>(settings: AiSettings, signal: AbortSignal, body: ModelMessage[] | null, read: (r: Response) => Promise<T>) {
  const { base, apiKey, model, stream } = validateAiSettings(settings, !!body)
  const timeout = AbortSignal.timeout(body ? 180_000 : 15_000)
  const combined = AbortSignal.any([signal, timeout])
  try {
    const response = await fetch(base + (body ? '/chat/completions' : '/models'), {
      method: body ? 'POST' : 'GET', credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', cache: 'no-store', signal: combined,
      headers: {
        ...(apiKey && { Authorization: 'Bearer ' + apiKey }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body ? JSON.stringify({ model, stream, messages: body }) : undefined,
    })
    if (!response.ok) throw new Error('HTTP ' + response.status + ' · ' + responseError(response.status))
    const result = await read(response)
    combined.throwIfAborted()
    return result
  } catch (error) {
    if (signal.aborted) throw signal.reason
    if (timeout.aborted) throw new Error('请求超时，请稍后重试。')
    if (error instanceof TypeError) throw new Error('无法连接服务，请检查网络、接口地址和跨域权限（CORS）。')
    if (error instanceof SyntaxError) throw new Error('接口未返回有效的 OpenAI 兼容数据，请检查地址。')
    throw error
  }
}

export function fetchAiModels(settings: AiSettings, signal: AbortSignal): Promise<string[]> {
  return request(settings, signal, null, async response => {
    const payload = await response.json()
    const entries = payload?.data ?? payload?.models ?? payload
    const models = new Set<string>()
    if (Array.isArray(entries)) for (const entry of entries) {
      const id = typeof entry === 'string' ? entry : entry?.id ?? entry?.name
      if (typeof id === 'string' && id.trim() && id.length <= 256 && !/[\r\n]/.test(id)) models.add(id.trim())
    }
    if (!models.size) throw new Error('服务未返回可选模型。')
    return [...models]
  })
}

function completionText(data: any, streaming: boolean) {
  if (data?.error) throw new Error('模型服务返回错误，请检查模型和访问权限。')
  const choice = data?.choices?.[0]
  if (choice?.finish_reason === 'length') throw new Error('回复超过模型长度限制，请缩小图表范围后重试。')
  if (choice?.finish_reason === 'content_filter') throw new Error('此请求被模型服务拦截，请调整描述。')
  const content = (streaming ? choice?.delta : choice?.message)?.content
  if (Array.isArray(content)) return content.map(block => typeof block?.text === 'string' ? block.text : '').join('')
  return typeof content === 'string' ? content : ''
}

export function chatCompletion(settings: AiSettings, messages: ModelMessage[], signal: AbortSignal, onText?: (text: string) => void) {
  return request(settings, signal, messages, async response => {
    let text = ''
    function add(content: string) {
      if (!content) return
      text += content
      if (text.length > 100_000) throw new Error('模型回复过长，请简化需求后重试。')
      onText?.(text)
    }
    if (response.headers.get('content-type')?.includes('text/event-stream') && response.body) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ''
      let finished = false
      let stopped = false
      try {
        while (!finished) {
          const { value, done } = await reader.read()
          buffer += value ?? ''
          const lines = buffer.split(/\r?\n/)
          buffer = done ? '' : lines.pop()!
          if (buffer.length > 512_000) throw new Error('模型返回了过长的数据。')
          for (const line of lines) {
            if (!line.startsWith('data:')) continue
            const event = line.slice(5).trim()
            if (event === '[DONE]') { finished = true; break }
            if (!event) continue
            const data = JSON.parse(event)
            add(completionText(data, true))
            if (data?.choices?.[0]?.finish_reason === 'stop') stopped = true
          }
          if (done) break
        }
        if (!finished && !stopped) throw new Error('流式回复中断，请重试或关闭流式回复。')
      } finally { await reader.cancel().catch(() => {}) }
    } else add(completionText(await response.json(), false))
    if (!text.trim()) throw new Error('模型没有返回可用的文字，请检查模型或重试。')
    return text.trim()
  })
}
