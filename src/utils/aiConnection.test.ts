import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AI_SETTINGS_KEY, aiProviders, apiBase, chatCompletion, defaultAiSettings, fetchAiModels,
  preferredModel, readAiSettings, saveAiSettings, validateAiSettings, type ChatMessage,
} from './aiConnection'
import { AI_PROMPT_KEY, DEFAULT_SYSTEM_PROMPT, MAX_SYSTEM_PROMPT, readSystemPrompt, saveSystemPrompt } from './aiPrompt'

const endpoint = 'https://api.xiaomimimo.com/v1'
const settings = { ...defaultAiSettings(), base: endpoint, apiKey: 'unit-test-only', model: 'mimo-v2.6-flash' }
const messages: ChatMessage[] = [{ role: 'user', content: '画一张流程图' }]
const signal = new AbortController().signal
function memoryStorage(name: 'localStorage' | 'sessionStorage') {
  const data = new Map<string, string>()
  vi.stubGlobal(name, {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => data.delete(key),
  })
  return data
}
afterEach(() => vi.unstubAllGlobals())

describe('本地助手配置', () => {
  it('预设可用，兼容带末尾斜杠或完整路径的 Base URL', () => {
    expect(defaultAiSettings()).toMatchObject({ base: 'https://api.deepseek.com', apiKey: '', remember: false })
    for (const provider of aiProviders) {
      for (const extra of ['', '/', '/chat/completions', '/models/']) expect(apiBase(provider.base + extra)).toBe(provider.base)
    }
    expect(apiBase(' https://example.com/custom/v1/// ')).toBe('https://example.com/custom/v1')
  })
  it('仅回环地址可用 HTTP，拒绝嵌入凭据、查询串和非网络协议', () => {
    for (const url of ['http://127.0.0.1:11434/v1', 'http://[::1]:1234/v1', 'http://localhost:8090']) expect(apiBase(url)).toBe(url)
    for (const url of [
      'http://localhost.example', 'http://127.fake.local', 'http://localhost@host.com', 'http://remote',
      'https://user:pass@example.com/v1', 'https://example.com/?token=a', 'https://example.com/#secret',
      'file:///tmp/service', 'not a URL', 'javascript:alert(1)',
    ]) expect(() => apiBase(url)).toThrow()
    expect(() => validateAiSettings({ ...settings, apiKey: '' })).toThrow(/密钥/)
    expect(() => validateAiSettings({ ...settings, apiKey: 'A\nTest' })).toThrow(/密钥/)
    expect(() => validateAiSettings({ ...settings, model: ' ' })).toThrow(/模型/)
  })
  it('默认密钥仅保留在当前标签页，切换服务后旧标签页不回填密钥', () => {
    const local = memoryStorage('localStorage')
    const session = memoryStorage('sessionStorage')
    expect(readAiSettings()).toBeNull()
    expect(saveAiSettings(settings)).toEqual(settings)
    expect(readAiSettings()).toEqual(settings)
    const content = local.get(AI_SETTINGS_KEY)!
    expect(content).not.toContain(settings.apiKey)
    const tab = [...session]
    session.clear()
    expect(readAiSettings()).toEqual({ ...settings, apiKey: '' })
    for (const [key, value] of tab) session.set(key, value)
    local.set(AI_SETTINGS_KEY, JSON.stringify({ ...JSON.parse(content), base: 'https://other.example/v1' }))
    expect(readAiSettings()?.apiKey).toBe('')
    local.set(AI_SETTINGS_KEY, JSON.stringify({ ...JSON.parse(content), revision: 'new' }))
    expect(readAiSettings()?.apiKey).toBe('')
  })
  it('记住和清除配置相互独立，损坏的配置不会阻止启动', () => {
    const local = memoryStorage('localStorage')
    const session = memoryStorage('sessionStorage')
    local.set(AI_SETTINGS_KEY, '{')
    expect(readAiSettings()).toBeNull()
    saveAiSettings(settings)
    saveAiSettings({ ...settings, remember: true })
    expect(session.size).toBe(0)
    expect(readAiSettings()).toEqual({ ...settings, remember: true })
    saveAiSettings(null)
    expect(local.size + session.size).toBe(0)
    expect(readAiSettings()).toBeNull()
  })
  it('存储拒绝新配置时保留原来可工作的设置', () => {
    memoryStorage('localStorage')
    memoryStorage('sessionStorage')
    saveAiSettings(settings)
    localStorage.setItem = () => { throw new Error('Quota') }
    expect(() => saveAiSettings({ ...settings, apiKey: 'another-test' })).toThrow(/无法保存/)
    expect(readAiSettings()).toEqual(settings)
  })
})

describe('本地系统提示词', () => {
  it('可以先写提示词再配置模型，不复制密钥或改变标签页凭据版本', () => {
    const local = memoryStorage('localStorage')
    const session = memoryStorage('sessionStorage')
    const rules = '你是绘图助手。\n完成用蓝色，失败用橙色。'
    expect(readSystemPrompt()).toBe(DEFAULT_SYSTEM_PROMPT)
    saveSystemPrompt(rules)
    expect(readAiSettings()).toBeNull()
    saveAiSettings(settings)
    expect(readSystemPrompt()).toBe(rules)
    const before = [local.get(AI_SETTINGS_KEY), ...session]
    saveSystemPrompt(rules + '保留标题。')
    expect([local.get(AI_SETTINGS_KEY), ...session]).toEqual(before)
    expect(local.get(AI_PROMPT_KEY)).not.toContain(settings.apiKey)
    saveSystemPrompt(DEFAULT_SYSTEM_PROMPT)
    expect(local.has(AI_PROMPT_KEY)).toBe(false)
    expect(readSystemPrompt()).toBe(DEFAULT_SYSTEM_PROMPT)
    expect(readAiSettings()).toEqual(settings)
  })
  it('拒绝空白和超长文本，存储受限时保留上一份规则', () => {
    const local = memoryStorage('localStorage')
    const full = '图'.repeat(MAX_SYSTEM_PROMPT)
    for (const bad of ['  \n', full + '图']) {
      local.set(AI_PROMPT_KEY, bad)
      expect(readSystemPrompt()).toBe(DEFAULT_SYSTEM_PROMPT)
      saveSystemPrompt(full)
      expect(() => saveSystemPrompt(bad)).toThrow()
      expect(readSystemPrompt()).toBe(full)
    }
    localStorage.setItem = () => { throw new Error('Quota') }
    expect(() => saveSystemPrompt('替代文本')).toThrow(/无法保存/)
    expect(readSystemPrompt()).toBe(full)
    localStorage.getItem = () => { throw new Error('SecurityError') }
    expect(readSystemPrompt()).toBe(DEFAULT_SYSTEM_PROMPT)
  })
})

describe('OpenAI 兼容模型服务', () => {
  it('合并重复模型，自动避开语音、嵌入模型，保留已选模型', async () => {
    const data = ['mimo-v2.5-tts', 'mimo-v2.5-asr', 'text-embedding-v3', 'mimo-v2.6-flash', 'mimo-v2.6-pro']
    const fetcher = vi.fn(async () => Response.json({ data: [...data, data[2], ''].map(id => ({ id })) }))
    vi.stubGlobal('fetch', fetcher)
    const list = await fetchAiModels({ ...settings, model: '' }, signal)
    expect(list).toEqual(data)
    expect(preferredModel(list, '')).toBe(data[3])
    expect(preferredModel(list, data[4])).toBe(data[4])
    expect(preferredModel(list.slice(0, 3), '')).toBe('')
    expect(fetcher).toHaveBeenCalledWith(endpoint + '/models', expect.objectContaining({
      method: 'GET', body: undefined, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { Authorization: 'Bearer ' + settings.apiKey },
    }))
  })
  it('免密的本地服务支持自选模型和 JSON 文本回复，不携带密钥', async () => {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: [{ text: '本地' }, { text: '答复' }] } }] }))
    vi.stubGlobal('fetch', fetcher)
    const local = { ...settings, base: 'http://localhost:11434/v1', model: 'my-local', apiKey: '', stream: false }
    expect(await chatCompletion(local, messages, signal)).toBe('本地答复')
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe(local.base + '/chat/completions')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(String(init.body))).toEqual({ messages, stream: false, model: local.model })
  })
  it('跨字节的中文流式回复只显示正文，能处理心跳和结束标记', async () => {
    const body = [
      ': keepalive',
      'data: {"choices":[{"delta":{"reasoning_content":"hidden"}}]}',
      'data: {"choices":[{"delta":{"content":"流程"}}]}',
      'data: {"choices":[{"delta":{"content":"图 🌳"}}]}',
      'data: [DONE]',
    ].join('\r\n\r\n')
    const stream = new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(body)) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', async () => new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=UTF-8' } }))
    const parts: string[] = []
    expect(await chatCompletion(settings, messages, signal, part => parts.push(part))).toBe('流程图 🌳')
    expect(parts).toEqual(['流程', '流程图 🌳'])
  })
  it('拒绝截断的流或超长回复，不把接口的错误正文或凭据带入提示', async () => {
    vi.stubGlobal('fetch', async () => new Response('data: {"choices":[{"delta":{"content":"a"}}]}', {
      headers: { 'Content-Type': 'text/event-stream' },
    }))
    await expect(chatCompletion(settings, messages, signal)).rejects.toThrow(/中断/)
    vi.stubGlobal('fetch', async () => Response.json({ choices: [{ finish_reason: 'length', message: { content: 'a' } }] }))
    await expect(chatCompletion(settings, messages, signal)).rejects.toThrow(/长度/)
    vi.stubGlobal('fetch', async () => Response.json({ choices: [{ message: { content: 'a'.repeat(100_001) } }] }))
    await expect(chatCompletion(settings, messages, signal)).rejects.toThrow(/过长/)
    for (const status of [400, 401, 403, 404, 429, 500]) {
      vi.stubGlobal('fetch', async () => new Response(settings.apiKey, { status }))
      await expect(chatCompletion(settings, messages, signal)).rejects.toThrow('HTTP ' + status)
      await expect(fetchAiModels(settings, signal)).rejects.not.toThrow(settings.apiKey)
    }
  })
})
