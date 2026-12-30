import { validateAiSettings, type AiSettings } from './aiSettings'
export * from './aiSettings'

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
