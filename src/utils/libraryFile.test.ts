import { matchingDocument } from './documentImport'
import { mergeNotice } from './libraryWorkflow'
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

describe('带子流程和情景的本地文档库', () => {
  function linked() {
    const parent = doc('报销', 'flowchart TD\nA --> B')
    const child = doc('细则', 'flowchart TD\nD --> E')
    const ref = { index:0, title:'', signature:'', count:1 }
    const route = { start:'A',path:['["A","B",""]:0'],completed:true }
    parent.links = [{ id:'ref1', label:'审批', key:'f:A', diagram:ref, target:child.id, page:ref }]
    parent.scenarios = [{ id:'walk', diagram:0, name:'复核', ...route, previous:route }]
    child.links = [{ id:'ref2', label:'复核', key:'f:D', diagram:ref, target:parent.id, page:ref }]
    return { version:1 as const, activeId:parent.id, documents:[parent,child] }
  }

  it('仅在单独确认后携带 SOP，清理额外字段，合并同一页时尊重本机草稿', () => {
    const lib = linked()
    const doc = lib.documents[0]
    const diagram = { ...doc.links![0].diagram, token: 'secret' }
    const row = { nodeId:'A', label:'A', owner:'出纳', description:'核对凭证', url:'secret' }
    const draft = { id:'draft', diagram, title:'差旅报销', purpose:'付款', rows:[row], password:'secret' }
    doc.sopDrafts = [draft]
    expect(serializeLibraryFile(lib,true,true)).not.toMatch(/sopDrafts|核对凭证|secret/)
    const bytes = serializeLibraryFile(lib,false,false,true)
    expect(bytes).not.toMatch(/secret|scenarios|ref1/)
    const source = parseLibraryFile(bytes).library
    const base = parseLibraryFile(serializeLibraryFile(lib)).library
    const merged = importLibrary(base, source, 'merge')
    expect(mergeNotice(base, merged)).toBe('已新增 1 份 SOP 草稿')
    const saved = merged.documents[0].sopDrafts![0]
    expect(saved.id).not.toBe('draft')
    expect(saved).toMatchObject({ title:'差旅报销', rows:[{ owner:'出纳', description:'核对凭证' }] })
    saved.purpose = '以本机为准'
    expect(importLibrary(merged, source, 'merge')).toBe(merged)
    expect(importLibrary(merged, source, 'replace').documents[0].sopDrafts![0].purpose).toBe('付款')
    const malformed = JSON.parse(bytes)
    malformed.documents[0].sopDrafts[0].rows[0].owner = 4
    expect(() => parseLibraryFile(JSON.stringify(malformed))).toThrow()
    delete malformed.sopDrafts
    expect(parseLibraryFile(JSON.stringify(malformed)).library.documents[0].sopDrafts).toBeUndefined()
  })

  it('合并结果只报告实际新增的文档、关联、情景和回收站内容', () => {
    const lib = linked()
    const local = parseLibraryFile(serializeLibraryFile(lib)).library
    const archive = { ...lib, trash: sample().trash }
    const updated = importLibrary(local, archive, 'merge')
    expect(mergeNotice(local, updated)).toBe('已新增 2 个子流程关联、1 条演练情景、回收站文档 1 份')
    expect(mergeNotice(updated, importLibrary(updated, archive, 'merge'))).toBe('已保留本地版本，未新增记录')
    const first = { ...local, documents: local.documents.slice(0, 1) }
    expect(mergeNotice(first, importLibrary(first, lib, 'merge'))).toBe('已新增 1 份文档、2 个子流程关联、1 条演练情景')
  })

  it('allows only workflow fields in a deliberate local export, never connection data', () => {
    const lib = linked()
    const parent = lib.documents[0]
    Object.assign(parent.links![0].page, { token:'private' })
    Object.assign(parent.scenarios![0].previous!, { password:'private' })
    Object.assign(parent, { sync:{ account:'private' }, pendingUpload:'private' })
    expect(serializeLibraryFile(lib)).not.toMatch(/scenarios|ref1|private/)
    const bytes = serializeLibraryFile(lib, false, true)
    expect(bytes).not.toContain('private')
    const snapshot = parseLibraryFile(bytes).library
    expect(snapshot.documents[0].scenarios?.[0].previous?.path).toEqual(['["A","B",""]:0'])
    expect(snapshot.documents[0].links?.[0].target).toBe(snapshot.documents[1].id)
    const broken = JSON.parse(bytes)
    broken.documents[0].scenarios[0].path = [2]
    expect(() => parseLibraryFile(JSON.stringify(broken))).toThrow()
  })

  for (const mode of ['merge','replace'] as const) it('remaps both directions, even when an endpoint was already present · ' + mode, () => {
    const lib = linked()
    const archive = parseLibraryFile(serializeLibraryFile(lib, false, true)).library
    const existed = parseLibraryFile(serializeLibraryFile(lib)).library
    const child = existed.documents[1]
    child.id = 'existing'
    const local = { ...existed, documents:[child], activeId:child.id }
    const merged = importLibrary(local,archive,mode)
    const parent = merged.documents.find(d => d.title === '报销')!
    const detail = merged.documents.find(d => d.title === '细则')!
    expect(detail.id === child.id).toBe(mode === 'merge')
    expect(parent.links?.[0].target).toBe(detail.id)
    expect(detail.links?.[0].target).toBe(parent.id)
    expect(parent.scenarios?.[0].name).toBe('复核')
    expect(importLibrary(merged,archive,'merge')).toBe(merged)
    expect(child.links).toBeUndefined()
  })

  it('only connects documents from the archive, including optional trash, and keeps conflicting local choices', () => {
    const lib = linked()
    const [parent,child] = lib.documents
    const split = { ...lib, documents:[parent], trash:[child] }
    const partial = parseLibraryFile(serializeLibraryFile(split,false,true)).library
    expect(partial.documents[0].links).toBeUndefined()
    const all = parseLibraryFile(serializeLibraryFile(split,true,true)).library
    const dest = importLibrary(sample(),all,'replace')
    expect(dest.documents[0].links?.[0].target).toBe(dest.trash?.[1].id)
    const incoming = parseLibraryFile(serializeLibraryFile(lib,false,true)).library
    const local = structuredClone(incoming)
    local.documents[0].links![0].target='old'
    local.documents[0].scenarios![0].start='other'
    const old = importLibrary(local,incoming,'merge')
    expect(old).toBe(local)
    expect(old.documents[0].links![0].target).toBe('old')
    expect(old.documents[0].scenarios![0].start).toBe('other')
  })
})

it('旧版布局上切换到手绘后立即导回，设置的字段顺序不会生成副本', () => {
  const local = sample()
  const original = local.documents[0]
  const sizing = original.settings.nodeSizing
  sizing.engine = 'elk'
  sizing.look = 'handDrawn'
  const backup = serializeLibraryFile(local, true)
  const incoming = parseLibraryFile(backup).library
  const copy = incoming.documents[0]
  expect(matchingDocument(local.documents, copy)).toBe(original)
  expect(importLibrary(local, incoming, 'merge')).toBe(local)
  for (const changed of [{ look: undefined }, { engine: undefined }, { padding: 0 }]) {
    copy.settings.nodeSizing = { ...sizing, ...changed }
    expect(matchingDocument(local.documents, copy)).toBeUndefined()
    expect(planLibraryImport(local, incoming, 'merge').documents).toEqual([copy])
  }
})
