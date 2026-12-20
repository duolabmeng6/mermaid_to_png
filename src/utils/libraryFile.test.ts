import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { createWorkDocument, readSettings, type DocumentLibrary } from './workDocuments'
import { importLibrary, parseLibraryFile, planLibraryImport, serializeLibraryFile } from './libraryFile'

function doc(title: string, code: string) {
  return createWorkDocument({ code, settings: readSettings({
    theme: 'dark', layout: 'horizontal', background: 'transparent', pngScale: 2, pngPadding: 16,
  }) }, title)
}
function sample() {
  const documents = [doc('同名', 'graph LR\r\nA --> B'), doc('同名', '未完成的图\n[')]
  const trash = [doc('已删', '不公开')]
  return { version: 1 as const, activeId: documents[1].id, documents, trash }
}
const content = (library: DocumentLibrary) => library.documents.map(({ id, ...rest }) => rest)

describe('整库文件', () => {
  it('只导出文档白名单，回收站必须明确选择', () => {
    const data = sample()
    Object.assign(data, { password: 'secret', assistant: { key: 'secret' } })
    Object.assign(data.documents[0].settings, { token: 'secret' })
    const file = serializeLibraryFile(data)
    expect(file).not.toContain('secret')
    expect(file).not.toContain('不公开')
    expect(parseLibraryFile('\uFEFF' + file).library.trash).toEqual([])
    const full = parseLibraryFile(serializeLibraryFile(data, true))
    expect(full.library.trash).toEqual(data.trash)
    expect(full.library.activeId).toBe(data.activeId)
    expect(Date.parse(full.exportedAt)).toBeGreaterThan(0)
  })

  it('拒绝错误版本、重复编号、缺少活动文档或损坏设置的完整批次', () => {
    const data = sample()
    const valid = JSON.parse(serializeLibraryFile(data, true))
    for (const patch of [
      { format: 'other' }, { version: 99 }, { exportedAt: null }, { activeId: 'bad' }, { documents: [] },
      { documents: [data.documents[0], { ...data.documents[1], code: null }] },
      { documents: [data.documents[0], { ...data.documents[1], settings: {} }] },
      { trash: [data.documents[0]] }, { trash: 'string' },
    ]) expect(() => parseLibraryFile(JSON.stringify({ ...valid, ...patch }))).toThrow()
    expect(() => parseLibraryFile('{"format":"mermaid-image-studio-document"}')).toThrow(/单份文档/)
    expect(() => parseLibraryFile('{')).toThrow()
  })

  it('同名不同内容保留两份，编号冲突隔离；重复合并不会增加副本', () => {
    const local = sample()
    const incoming = structuredClone(local)
    incoming.documents[0].code += ' --> C'
    incoming.documents[1].updatedAt = new Date(0).toISOString()
    incoming.trash.push(doc('删除 2', '历史'))
    const copy = structuredClone(local)
    const plan = planLibraryImport(local, incoming, 'merge')
    expect(plan.skipped).toBe(1)
    const next = importLibrary(local, incoming, 'merge')
    expect(next.activeId).toBe(local.activeId)
    expect(next.documents.map(d => d.code)).toEqual([...local.documents.map(d => d.code), incoming.documents[0].code])
    expect(new Set([...next.documents, ...next.trash!].map(d => d.id)).size).toBe(5)
    expect(importLibrary(next, incoming, 'merge')).toBe(next)
    expect(local).toEqual(copy)
  })

  it('替换重建文档身份与当前选择，保留本地回收站', () => {
    const local = sample()
    const incoming = parseLibraryFile(serializeLibraryFile(sample())).library
    const next = importLibrary(local, incoming, 'replace')
    expect(next.trash).toEqual(local.trash)
    expect(next.activeId).toBe(next.documents[1].id)
    expect(next.activeId).not.toBe(incoming.activeId)
    expect(content(next)).toEqual(content(incoming))
  })

  it('源码相同但设置不同的版本独立保留，合并时保留备份中有意创建的相同副本', () => {
    const local = sample()
    const incoming = structuredClone(local)
    const first = incoming.documents[0]
    incoming.documents.push({ ...first, id: 'copy' })
    incoming.documents.push({ ...first, id: 'restyled', settings: { ...first.settings, pngScale: 4 } })
    const next = importLibrary(local, incoming, 'merge')
    expect(next.documents.map(doc => doc.settings.pngScale)).toEqual([2, 2, 2, 4])
    expect(importLibrary(next, incoming, 'merge')).toBe(next)
  })

  it('大批量导出、合并和替换时，文档与回收站均可超过 50 份', () => {
    const local = sample()
    const documents = Array.from({ length: 1000 }, (_, i) => doc(String(i), '图 ' + i))
    const trash = documents.map(item => doc('删除' + item.title, ''))
    const source = { version: 1 as const, documents, trash, activeId: documents[830].id }
    const incoming = parseLibraryFile(serializeLibraryFile(source, true)).library
    expect(incoming).toEqual(source)
    const merged = importLibrary(local, incoming, 'merge')
    expect(merged.documents).toHaveLength(1002)
    expect(merged.trash).toHaveLength(1001)
    expect(importLibrary(merged, incoming, 'merge')).toBe(merged)
    const replacement = importLibrary(local, incoming, 'replace')
    expect(replacement.documents).toHaveLength(1000)
    expect(replacement.activeId).toBe(replacement.documents[830].id)
    expect(replacement.trash).toHaveLength(1001)
  })

  it('随机草稿、重复内容、同名文档和任意当前选择均可跨浏览器往返', () => {
    fc.assert(fc.property(fc.array(fc.tuple(fc.boolean(), fc.string()), { minLength: 1, maxLength: 15 }), fc.nat(),
      (entries, n) => {
        const documents = entries.map(([a, code]) => doc(a ? '方案' : '副本', code))
        const index = n % entries.length
        const incoming = { version: 1 as const, activeId: documents[index].id, documents }
        const archive = parseLibraryFile(serializeLibraryFile(incoming)).library
        const next = importLibrary(sample(), archive, 'replace')
        expect(content(next)).toEqual(content(incoming))
        expect(next.activeId).toBe(next.documents[index].id)
        expect(importLibrary(next, archive, 'merge')).toBe(next)
      }))
  })
})
