import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DAV_PROFILE_KEY, readProfile, sameAddress, writeProfile } from './davCredentials'

describe('WebDAV 登录偏好', () => {
  const address = { base: 'https://example.com/dav/', username: '工作台' }
  const storage = new Map<string, string>()
  beforeEach(() => {
    storage.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('旧版地址可直接使用，不自动启用密码或读取意外字段', () => {
    storage.set(DAV_PROFILE_KEY, JSON.stringify({ ...address, base: 'https://example.com/dav', password: 'discard' }))
    const saved = readProfile()
    expect(saved).toMatchObject(address)
    expect(saved).not.toHaveProperty('password')
    expect(saved?.credential).toBeUndefined()
    expect(sameAddress(saved, address)).toBe(true)
    expect(sameAddress(saved, { ...address, username: '另一位' })).toBe(false)
    expect(sameAddress(saved, { ...address, base: address.base + 'other/' })).toBe(false)
  })

  it('只有地址、账号、密文标识和暂停状态可以写入偏好', () => {
    const profile = { ...address, credential: crypto.randomUUID(), paused: true }
    const session = { ...profile, password: 'not-for-web-storage', account: 'digest' }
    writeProfile(session)
    expect(readProfile()).toEqual(profile)
    expect(JSON.parse(storage.get(DAV_PROFILE_KEY)!)).toEqual(profile)
    writeProfile(address)
    expect(JSON.parse(storage.get(DAV_PROFILE_KEY)!)).toEqual(address)
    writeProfile()
    expect(storage.size).toBe(0)
  })

  it('损坏、无权限或含不安全地址的登录偏好不阻断本地启动', () => {
    for (const invalid of ['{', 'false', 'null', '{"base":"https://example.com"}',
      ...['http://example.com/', 'https://u:p@example.com/', 'https://example.com/?q'].map(base =>
        JSON.stringify({ ...address, base }))]) {
      storage.set(DAV_PROFILE_KEY, invalid)
      expect(readProfile()).toBeUndefined()
    }
    storage.set(DAV_PROFILE_KEY, JSON.stringify({ ...address, credential: 'damaged' }))
    expect(readProfile()?.credential).toBeUndefined()
    localStorage.getItem = () => { throw new DOMException('Denied', 'SecurityError') }
    expect(readProfile()).toBeUndefined()
  })
})
