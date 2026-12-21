import { afterEach, describe, expect, it, vi } from 'vitest'
import { AI_SETTINGS_KEY, defaultAiSettings, readAiSettings, saveAiSettings, validateAiSettings } from './aiConnection'
import { DEFAULT_SYSTEM_PROMPT, readSystemPrompt, saveSystemPrompt } from './aiPrompt'
import { CONFIG_LINK_KEY, configLink, configPlan, requiresReview } from './configSync'
import { DAV_PROFILE_KEY, readDavDefaults, saveDavDefault } from './davCredentials'
import { applySystemConfig, decodeSettings, encodeSettings, restoredAssistant, systemConfig } from './davSettings'
import { DAV_SETTINGS_FILE, childName, readDavSettings, readDav, writeDavSettings, DavRevisionConflict } from './webDav'

const ai = { ...defaultAiSettings(), apiKey: 'only-for-unit-tests', remember: true }
const custom = '流程图用蓝色。\n保留原本的节点。'
const full = systemConfig(ai, custom, false, true)
const basic = systemConfig(ai, DEFAULT_SYSTEM_PROMPT, true, false)
const dav = { base: 'https://dav.example/folder/', username: 'fixture', password: 'test-only' }
const signal = new AbortController().signal

function storage() {
  const values = new Map<string, string>()
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => values.delete(key),
  }
  vi.stubGlobal('localStorage', store)
  vi.stubGlobal('sessionStorage', { ...store, getItem: () => null, setItem: () => {}, removeItem: () => {} })
  return store
}
afterEach(() => vi.unstubAllGlobals())

describe('WebDAV 系统配置', () => {
  it('只携带明确选择的设置和已记住的密钥，使用新 IV 保护每个文件', async () => {
    const a = await encodeSettings(full)
    expect(a).not.toBe(await encodeSettings(full))
    for (const text of [ai.apiKey, ai.base, ai.model, custom]) expect(a).not.toContain(text)
    expect(await decodeSettings(a)).toEqual(full)
    expect(await decodeSettings(await encodeSettings(basic))).toEqual(basic)
    expect(basic.assistant).not.toHaveProperty('apiKey')
    expect(basic.prompt).toBeNull()
    expect(systemConfig({ ...ai, remember: false }, custom, false, true).assistant).not.toHaveProperty('apiKey')
    expect(await decodeSettings(await encodeSettings({ ...full, ...dav }))).toEqual(full)
  })
  it('拒绝损坏密文、未知版本、无效地址、超长提示词和错误类型', async () => {
    const saved = JSON.parse(await encodeSettings(full))
    for (const change of [{ format: 'wrong' }, { iv: '' }, { data: saved.data.slice(4) }, { data: 'x'.repeat(100000) }]) {
      await expect(decodeSettings(JSON.stringify({ ...saved, ...change }))).rejects.toThrow(/损坏/)
    }
    for (const change of [{ prompt: '  ' }, { prompt: 'x'.repeat(8001) }, { createInCloud: 0 },
      { assistant: { ...ai, base: 'http://remote.example' } }, { assistant: { ...ai, model: 'invalid\nmodel' } }]) {
      await expect(encodeSettings({ ...full, ...change } as typeof full)).rejects.toThrow()
    }
  })
  it('下载不带密钥的配置时只保留相同接口的密钥，不把临时密钥变成永久密钥', () => {
    const tab = { ...ai, remember: false }
    expect(restoredAssistant(basic.assistant, tab, true)).toEqual(tab)
    expect(restoredAssistant(full.assistant, null, false)?.apiKey).toBe('')
    expect(restoredAssistant(full.assistant, null, true)).toEqual(ai)
    expect(restoredAssistant(basic.assistant, { ...ai, base: ai.base + '/v2' }, true)?.apiKey).toBe('')
    storage()
    applySystemConfig(basic, true)
    expect(readAiSettings()?.model).toBe(ai.model)
    expect(() => validateAiSettings(readAiSettings()!)).toThrow(/密钥/)
  })
  it('恢复配置不改 WebDAV 登录信息，写入失败时回滚已写入部分', () => {
    const store = storage()
    saveDavDefault('rememberLogin', false)
    store.setItem(DAV_PROFILE_KEY, 'unchanged')
    saveSystemPrompt('本机模板')
    const previous = { ...ai, model: 'old-model' }
    saveAiSettings(previous)
    const set = store.setItem
    store.setItem = (key, value) => { if (key === AI_SETTINGS_KEY) throw new Error('quota'); set(key, value) }
    expect(() => applySystemConfig(full, true)).toThrow(/无法保存/)
    expect(readAiSettings()).toEqual(previous)
    expect(readSystemPrompt()).toBe('本机模板')
    expect(readDavDefaults()).toEqual({ rememberLogin: false, createInCloud: true })
    store.setItem = set
    applySystemConfig(full, true)
    expect(readAiSettings()).toEqual(ai)
    expect(readSystemPrompt()).toBe(custom)
    expect(readDavDefaults()).toEqual({ rememberLogin: false, createInCloud: false })
    expect(store.getItem(DAV_PROFILE_KEY)).toBe('unchanged')
  })
  it('首次连接、单端更新、两端同时修改和远端移除按共同基线判断', () => {
    const store = storage()
    const link = configLink('acct')
    expect(link.automatic || link.includeKey).toBe(false)
    expect(configPlan(link, 'a')).toBe('upload')
    expect(configPlan(link, 'a', 'b')).toBe('choose')
    link.last = { local: 'a', remote: 'b', at: 1 }
    expect(configPlan(link, 'a')).toBe('missing')
    expect(configPlan(link, 'a', 'b')).toBe('equal')
    expect(configPlan(link, 'c', 'c')).toBe('equal')
    expect(configPlan(link, 'a', 'c')).toBe('download')
    expect(configPlan(link, 'c', 'b')).toBe('upload')
    expect(configPlan(link, 'c', 'd')).toBe('conflict')
    store.setItem(CONFIG_LINK_KEY, JSON.stringify({ ...link, automatic: true, includeKey: true }))
    expect(configLink('acct').includeKey).toBe(true)
    expect(configLink('elsewhere')).toMatchObject({ automatic: false, includeKey: false })
    expect(requiresReview('upload', basic, full)).toBe(true)
    expect(requiresReview('download', full, { ...basic, assistant: null })).toBe(true)
  })
  it('固定配置地址不能作为文档打开。首次上传和再次写入都有条件保护', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    vi.stubGlobal('fetch', fetch)
    expect(childName(dav.base, DAV_SETTINGS_FILE)).toBeUndefined()
    await expect(readDav(dav, { name: DAV_SETTINGS_FILE, size: null, modified: null, etag: '' }, signal)).rejects.toThrow()
    await expect(writeDavSettings(dav, 'data', 'W/"old"', signal)).rejects.toThrow(/ETag/)
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
    expect(await readDavSettings(dav, signal)).toBeNull()
    fetch.mockResolvedValueOnce(new Response(null, { status: 201 }))
    await writeDavSettings(dav, 'data', null, signal)
    expect(fetch.mock.calls[1][0]).toBe(dav.base + DAV_SETTINGS_FILE)
    expect(fetch.mock.calls[1][1]?.headers).toMatchObject({ 'If-None-Match': '*' })
    fetch.mockResolvedValueOnce(new Response('', { status: 412 }))
    await expect(writeDavSettings(dav, 'data', '"tag"', signal)).rejects.toBeInstanceOf(DavRevisionConflict)
    expect(fetch.mock.calls[2][1]?.headers).toMatchObject({ 'If-Match': '"tag"' })
  })
})
