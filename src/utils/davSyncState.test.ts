import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { fingerprint, sameLink, storedLink, syncPlan, type DavLink } from './davSyncState'
import { davSession } from './webDav'
import { changedSettings, syncPreview } from './syncPreview'
import { createWorkDocument, parseLibrary, readSettings, serializeWorkDocument } from './workDocuments'
import { parseLibraryFile, serializeLibraryFile } from './libraryFile'

const link: DavLink = { account: 'a'.repeat(64), name: '订单.md', digest: 'd'.repeat(64),
  syncedAt: new Date().toISOString(), auto: true, dirty: false }

describe('WebDAV 三方同步决策', () => {
  it('版本比较保持短源码逐字不变，长源码在首个差异处截取', () => {
    fc.assert(fc.property(fc.string(), fc.string(), (left, right) => {
      const { before, mark, after } = syncPreview(left, right)
      expect(before + mark + after).toBe(left)
    }))
    const shared = '节点\n'.repeat(10000)
    const result = syncPreview(shared + '更改后\n结束', shared + '初稿\n结束')
    expect(result.mark).toBe('更改后')
    expect(result.before.length).toBeLessThan(500)
    const full = syncPreview(shared + '更改后\n结束', shared + '初稿\n结束', 'full')
    expect(full).toMatchObject({ line: 10001, before: shared, mark: '更改后', after: '\n结束', clipped: false })
    expect(syncPreview('A\nB\nC', 'A\nB').mark).toBe('C')
    expect(syncPreview('A\nB', 'A\nB\nC').mark).toBe('')
  })

  it('对比能直接看见超长单行末尾的差异，保留中文和完整表情', () => {
    const prefix = '节点🌰'.repeat(9000)
    const suffix = '📎'.repeat(6000)
    const result = syncPreview(prefix + '🧭采购' + suffix, prefix + '🧾财务' + suffix)
    expect(result.clipped).toBe(true)
    expect(result.line).toBe(1)
    expect(result.before.length).toBeLessThan(500)
    expect(result.mark).toBe('🧭采购')
    expect(result.after.length).toBeLessThan(8192)
    for (const part of [result.before, result.mark, result.after]) {
      expect(new TextDecoder().decode(new TextEncoder().encode(part))).toBe(part)
    }
  })

  it('替换、追加与删除均定位第一处不同，设置变化不会误标源码', () => {
    const a = 'flowchart LR\n  A[客服审核] --> B'
    const b = a.replace('客服', '财务')
    expect(syncPreview(a, b)).toMatchObject({ line: 2, mark: '客服' })
    expect(syncPreview(b, a)).toMatchObject({ line: 2, mark: '财务' })
    expect(syncPreview(a, a)).toMatchObject({ line: 0, mark: '' })
    expect(syncPreview(a, a + '\nB --> C')).toMatchObject({ line: 3, mark: '' })
    expect(syncPreview(a + '\nB --> C', a)).toMatchObject({ line: 3, mark: 'B --> C' })
    const shorter = a.replace('客服', '')
    expect(syncPreview(shorter, a)).toMatchObject({ line: 2, mark: '' })
    expect(syncPreview(a, shorter)).toMatchObject({ line: 2, mark: '客服' })
  })

  it('源码一致时也能发现背景、排版与节点设置差异', () => {
    const local = readSettings()
    const remote = readSettings({ layout: 'vertical', background: 'white' })
    remote.nodeSizing.fontSize = 23
    expect(changedSettings(local, remote)).toBe('排版 跟随代码 · 背景 跟随主题 · 字号 默认')
    expect(changedSettings(remote, local)).toBe('排版 竖版 · 背景 白色 · 字号 23')
    remote.nodeSizing.engine = 'elk'
    expect(changedSettings(remote, local)).toContain('旧版排版标记 ELK')
  })
  it('只有本机修改且明确允许上传时才会写远端，拉取只替换没有本机修改的版本', () => {
    const revision = fc.constantFrom('a', 'b', 'c', 'd')
    fc.assert(fc.property(revision, revision, revision, fc.boolean(), (base, local, remote, upload) => {
      const result = syncPlan(base, local, remote, upload)
      expect(result === 'push').toBe(upload && base === remote && local !== base)
      expect(result === 'pending').toBe(!upload && base === remote && local !== base)
      expect(result === 'pull').toBe(base === local && base !== remote)
      expect(result === 'equal').toBe(local === remote)
      expect(result === 'conflict').toBe(new Set([base, local, remote]).size === 3)
    }), { numRuns: 256 })
  })

  it('设备标识与密码、尾斜线无关，地址或账号改变不复用关联', async () => {
    const input = { base: 'https://EXAMPLE.test/dav', username: 'me', password: 'test-only' }
    const { account } = await davSession(input)
    expect((await davSession({ ...input, base: 'https://example.test/dav/', password: 'changed' })).account).toBe(account)
    expect((await davSession({ ...input, username: 'other' })).account).not.toBe(account)
    expect((await davSession({ ...input, base: 'https://example.test/Dav/' })).account).not.toBe(account)
  })

  it('标题、源码、排版和出图设置计入版本，修改时间、本机编号和关联信息不参与', async () => {
    const doc = createWorkDocument({ code: 'graph TD\nA --> B', settings: readSettings() })
    const hash = (patch: Partial<typeof doc>) => fingerprint(serializeWorkDocument({ ...doc, ...patch }))
    const base = await hash({})
    expect(await hash({ id: 'device B', updatedAt: '', sync: link })).toBe(base)
    for (const patch of [{ title: 'new' }, { code: doc.code + ' ' }, { settings: readSettings({ theme: 'forest' }) },
      { settings: readSettings({ layout: 'horizontal' }) }, { settings: readSettings({ pngScale: 2 }) }]) {
      expect(await hash(patch)).not.toBe(base)
    }
  })

  it('只恢复本机有效关联，拒绝重复目标，文件导入导出不能继承关联或启用自动上传', () => {
    const doc = { ...createWorkDocument({ code: 'test', settings: readSettings() }), sync: link }
    const library = { version: 1 as const, activeId: doc.id, documents: [doc, { ...doc, id: 'other' }], trash: [{ ...doc, id: 'gone' }] }
    const local = parseLibrary(JSON.stringify(library))
    expect(local.documents[0].sync).toEqual(link)
    expect(local.documents[1].sync).toBeUndefined()
    expect(local.trash?.[0].sync).toBeUndefined()
    expect(serializeWorkDocument(doc)).not.toContain(link.account)
    const archive = serializeLibraryFile(library, true)
    expect(archive).not.toContain(link.name)
    const hostile = { ...JSON.parse(archive), ...library }
    const imported = parseLibraryFile(JSON.stringify(hostile)).library
    expect(JSON.stringify(imported)).not.toContain(link.account)
  })

  it('待上传只属于本机新建文档，导入和回收站不能触发上传', () => {
    const doc = { ...createWorkDocument({ code: 'test', settings: readSettings() }), pendingUpload: link.account }
    const library = { version: 1 as const, activeId: doc.id, documents: [
      doc, { ...doc, id: 'broken', pendingUpload: 'invalid' }, { ...doc, id: 'linked', sync: link },
      { ...doc, id: 'restore', restoreHint: link },
    ], trash: [{ ...doc, id: 'gone' }] }
    const restored = parseLibrary(JSON.stringify(library))
    expect(restored.documents.map(item => item.pendingUpload)).toEqual([link.account, undefined, undefined, undefined])
    expect(restored.trash?.[0].pendingUpload).toBeUndefined()
    expect(serializeWorkDocument(doc)).not.toContain(link.account)
    const archive = serializeLibraryFile(library, true)
    expect(archive).not.toContain(link.account)
    const hostile = { ...JSON.parse(archive), ...library }
    expect(JSON.stringify(parseLibraryFile(JSON.stringify(hostile)))).not.toContain(link.account)
  })

  it('上传回执仅保存在本机，损坏的回执不能重新触发首次上传', () => {
    const receipt = { name: link.name, digest: link.digest }
    const doc = { ...createWorkDocument({ code: 'test', settings: readSettings() }), pendingUpload: link.account,
      uploadReceipt: { ...receipt, ignored: true } }
    const library = { version: 1 as const, activeId: doc.id, documents: [doc,
      { ...doc, id: 'bad-name', uploadReceipt: { ...receipt, name: '../file.md' } },
      { ...doc, id: 'bad-digest', uploadReceipt: { ...receipt, digest: 'oops' } },
      { ...doc, id: 'orphan', pendingUpload: undefined },
      { ...doc, id: 'linked', sync: link },
    ], trash: [{ ...doc, id: 'deleted' }] }
    const restored = parseLibrary(JSON.stringify(library))
    expect(restored.documents.map(item => item.uploadReceipt)).toEqual([receipt, undefined, undefined, undefined, undefined])
    expect(restored.documents.map(item => item.pendingUpload)).toEqual([link.account, undefined, undefined, undefined, undefined])
    expect(restored.trash?.[0].uploadReceipt).toBeUndefined()
    expect(serializeWorkDocument(doc)).not.toContain('uploadReceipt')
    expect(serializeLibraryFile(library, true)).not.toContain('uploadReceipt')
    expect(JSON.stringify(parseLibraryFile(JSON.stringify({ ...JSON.parse(serializeLibraryFile(library)), ...library })))).not.toContain('uploadReceipt')
  })

  it('只保留旧格式文档的本地内容，清除旧版关联和待上传目标', () => {
    const doc = createWorkDocument({ code: 'flowchart TD\n  A-->B', settings: readSettings() }, '旧稿')
    const stale = { ...link, name: '旧稿.mermaid-studio.json', dirty: true }
    const data = {
      version: 1, activeId: doc.id, documents: [
        { ...doc, sync: stale },
        { ...doc, id: 'waiting', pendingUpload: stale.account, uploadReceipt: stale },
        { ...doc, id: 'restored', restoreHint: stale },
      ],
    }
    const library = parseLibrary(JSON.stringify(data))
    expect(library.documents).toEqual(data.documents.map(({ id }) => ({ ...doc, id })))
  })
  it('无法验证的本机元数据降级为普通本地文档', () => {
    for (const patch of [{ account: 'bad' }, { digest: null }, { name: '../x.md' },
      { name: '%2fx.md' }, { name: 'x.mermaid-library.json' }, { name: '旧稿.mermaid-studio.json' }, { auto: 'true' },
      { dirty: 1 }, { syncedAt: 'invalid' }]) {
      expect(storedLink({ ...link, ...patch } as DavLink)).toBeUndefined()
    }
    expect(sameLink(link, { ...link, dirty: true })).toBe(true)
    expect(sameLink(link, { ...link, auto: false })).toBe(false)
    expect(sameLink(undefined, link)).toBe(false)
  })
})
