import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  BACKUP_KEY,
  LIBRARY_KEY,
  createWorkDocument,
  flowDocumentTitle,
  importWorkDocument,
  parseDocumentContent,
  LibraryConflict,
  parseBackup,
  parseLibrary,
  saveLibrary,
  searchDocuments,
  serializeWorkDocument,
  type DocumentContent,
  type DocumentLibrary,
} from './workDocuments'
import { readDiagramAppearance } from './diagramAppearance'

const content: DocumentContent = {
  code: 'mindmap\n  root((中文中心))',
  settings: {
    theme: 'business-blue',
    layout: 'horizontal',
    nodeSizing: readDiagramAppearance({ width: 280, padding: 0, fontSize: 18 }),
    background: 'transparent',
    pngScale: 3,
    pngPadding: 48,
  },
}

it('sorts once before filtering, including tied timestamps in different time zones', () => {
  const entries = [
    ['审批 10', '2026-12-15T01:00:00Z'],
    ['审批 2', '2026-12-15T09:00:00+08:00'],
    ['审批 3', '2026-12-14T20:01:00-05:00'],
    ['审批 12', '2026-12-15T00:59:00Z'],
  ]
  let reads = 0
  const docs = entries.map(([title, date]) => ({
    ...createWorkDocument({ ...content, code: 'flowchart TD\n CLAIM --> ' + title }, title),
    get updatedAt() { reads++; return date },
  }))
  const recent = searchDocuments(docs, '', 'updatedAt')
  expect(searchDocuments(recent, '  claim  ').map(d => d.title)).toEqual(['审批 3', '审批 10', '审批 2', '审批 12'])
  expect(searchDocuments(recent, '1').map(d => d.title)).toEqual(['审批 10', '审批 12'])
  expect(reads).toBe(docs.length)
  expect(searchDocuments(docs, '', 'title', false).map(d => d.title)).toEqual(['审批 2', '审批 3', '审批 10', '审批 12'])
  expect(docs.map(d => d.title)).toEqual(entries.map(([name]) => name))
})

function fixture() {
  const document = createWorkDocument(content, '方案 A')
  const library: DocumentLibrary = { version: 1, activeId: document.id, documents: [document] }
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
  return { library, storage, data, document }
}

describe('可编辑文档与可靠存储', () => {
  it('已有文档、含历史的空稿和多文档库不因残留的占位标记而被隐藏', () => {
    const blank = createWorkDocument({ ...content, code: '' })
    const read = (docs: unknown[], emptyCanvas = blank.id) =>
      parseLibrary(JSON.stringify({ version: 1, documents: docs, activeId: blank.id, emptyCanvas })).emptyCanvas
    expect(read([blank])).toBe(blank.id)
    expect(read([blank], 'past')).toBeUndefined()
    expect(read([blank, createWorkDocument(content)])).toBeUndefined()
    for (const change of [{ code: ' ' }, { title: '预算' }, { titleMode: 'manual' }, { revisions: [] }, { sync: {} }]) {
      expect(read([{ ...blank, ...change }])).toBeUndefined()
    }
  })
  it('完整往返源码、主题、排版、背景和导出倍率，导入获得独立身份', () => {
    const original = createWorkDocument(content, '中文方案')
    const imported = importWorkDocument(serializeWorkDocument(original))
    expect(imported.id).not.toBe(original.id)
    expect(imported.title).toBe(original.title)
    expect(parseDocumentContent(imported)).toEqual(content)
    imported.settings.nodeSizing.width = 400
    expect(original.settings.nodeSizing.width).toBe(280)
  })
  it('允许语法未完成的源码备份，不以能否渲染决定是否保存', () => {
    const draft = createWorkDocument({ ...content, code: 'flowchart LR\n A[' })
    expect(importWorkDocument(serializeWorkDocument(draft)).code).toBe(draft.code)
  })
  it('回收站可保留本机历史，但不能成为当前文档或携带上传任务', () => {
    const { library, document } = fixture()
    const gone = { ...document, id: 'trash', pendingUpload: 'f'.repeat(64),
      revisions: [{ code: '申请原稿', at: document.updatedAt, reason: '清空前' }] }
    const source = { ...library, trash: [gone] }
    const restored = parseLibrary(JSON.stringify(source))
    expect(restored.trash?.[0].revisions).toEqual(gone.revisions)
    expect(restored.trash?.[0].pendingUpload).toBeUndefined()
    expect(restored.documents[0].revisions).toBeUndefined()
    expect(() => parseLibrary(JSON.stringify({ ...source, activeId: gone.id }))).toThrow()
  })
  it('保存时会再次检查已读取的文档，拒绝就地损坏的样式并保留最后一版', () => {
    const { library, storage } = fixture()
    const source = saveLibrary(storage, library)
    const loaded = parseLibrary(source)
    loaded.documents[0].settings.nodeSizing.fontSize = -1
    expect(() => saveLibrary(storage, loaded, { valid: true, source })).toThrow()
    expect(storage.getItem(LIBRARY_KEY)).toBe(source)
    expect(storage.getItem(BACKUP_KEY)).toBeNull()
  })
  it('拒绝无效配置，避免导入后悄悄丢失样式', () => {
    expect(() =>
      parseDocumentContent({ ...content, settings: { ...content.settings, pngScale: 99 } }),
    ).toThrow()
    expect(() =>
      parseDocumentContent({ ...content, settings: { ...content.settings, nodeSizing: {} } }),
    ).toThrow()
  })
  it('拒绝重复文档编号和不存在的当前文档', () => {
    const { library, document } = fixture()
    expect(() => parseLibrary(JSON.stringify({ ...library, documents: [document, document] }))).toThrow()
    expect(() => parseLibrary(JSON.stringify({ ...library, activeId: 'missing' }))).toThrow()
  })
  it('保存新状态前保留上一次有效文档库，可还原完整旧内容', () => {
    const { library, storage, data, document } = fixture()
    saveLibrary(storage, library)
    document.code = '修改后'
    saveLibrary(storage, library)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents[0]?.code).toBe('修改后')
    expect(parseLibrary(data.get(BACKUP_KEY)!).documents[0]?.code).toBe(content.code)
  })
  it('重复保存同一状态不会把备份替换掉', () => {
    const { library, storage, data, document } = fixture()
    saveLibrary(storage, library)
    document.code = '修改后'
    saveLibrary(storage, library)
    saveLibrary(storage, library)
    expect(parseLibrary(data.get(BACKUP_KEY)!).documents[0]?.code).toBe(content.code)
  })
  it('损坏的主存储不会覆盖有效备份', () => {
    const { library, storage, data } = fixture()
    data.set(BACKUP_KEY, JSON.stringify(library))
    data.set(LIBRARY_KEY, '{broken')
    const backup = data.get(BACKUP_KEY)
    saveLibrary(storage, library)
    expect(data.get(BACKUP_KEY)).toBe(backup)
  })
  it('存储配额不足时保留旧主存储并明确失败', () => {
    const { library, storage, data, document } = fixture()
    saveLibrary(storage, library)
    const previous = data.get(LIBRARY_KEY)
    document.code = '不能存入的新内容'
    expect(() =>
      saveLibrary(
        {
          ...storage,
          setItem: () => {
            throw new Error('quota')
          },
        },
        library,
      ),
    ).toThrow('quota')
    expect(data.get(LIBRARY_KEY)).toBe(previous)
  })
  it.each(['null', '[]', '{}', '{"version":2}', '{'])('拒绝异常文件 %s', (source) => {
    expect(() => importWorkDocument(source)).toThrow()
    expect(() => parseLibrary(source)).toThrow()
  })
  it('迁移没有回收站的旧文档库，并拒绝回收站与活动文档身份冲突', () => {
    const { library, document } = fixture()
    expect(parseLibrary(JSON.stringify(library)).trash).toEqual([])
    expect(() => parseLibrary(JSON.stringify({ ...library, trash: [document] }))).toThrow()
  })
})

it('其他窗口在校验前或写备份时更新主记录，旧窗口不会覆盖新内容', async () => {
  await fc.assert(
    fc.property(fc.boolean(), fc.string(), fc.string(), (early, local, remote) => {
      const { library, document, data, storage } = fixture()
      const source = saveLibrary(storage, library)
      document.code = '远端' + remote
      const other = JSON.stringify(library)
      document.code = '本地' + local
      if (early) data.set(LIBRARY_KEY, other)
      const concurrent = {
        ...storage,
        setItem(key: string, value: string) {
          if (key === BACKUP_KEY) data.set(LIBRARY_KEY, other)
          storage.setItem(key, value)
        },
      }
      expect(() => saveLibrary(concurrent, library, { source, valid: true })).toThrow(LibraryConflict)
      expect(data.get(LIBRARY_KEY)).toBe(other)
      expect(data.get(BACKUP_KEY)).toBe(early ? undefined : source)
    }),
  )
})

it('主库或备份触发配额时缩小备份，主库保持旧版可读，备份可恢复原有内容', async () => {
  await fc.assert(
    fc.property(
      fc.boolean(),
      fc.boolean(),
      fc.string({ maxLength: 60 }),
      fc.nat(6),
      (failFirst, purge, text, n) => {
        const { library, document, storage, data } = fixture()
        document.code = '标题中文😀\r\n'.repeat(240 + n) + text
        const deleted = createWorkDocument(content, '已删')
        library.trash = [deleted]
        const source = saveLibrary(storage, library)
        const expected = parseLibrary(source)
        if (purge) {
          library.trash = []
          expected.trash = []
        }
        document.code = '更新后' + text
        let first = true
        const limited = {
          ...storage,
          setItem(key: string, value: string) {
            if (first && key === (failFirst ? BACKUP_KEY : LIBRARY_KEY)) {
              first = false
              throw new DOMException('full', 'QuotaExceededError')
            }
            storage.setItem(key, value)
          },
        }
        saveLibrary(limited, library, { source, valid: true, purgeTrash: purge })
        expect(parseLibrary(data.get(LIBRARY_KEY)!)).toEqual(library)
        const packed = data.get(BACKUP_KEY)!
        expect(packed.length).toBeLessThan(source.length)
        expect(parseBackup(packed)).toEqual(expected)
        const [format, amount, encoded] = packed.split(':')
        const broken = atob(encoded)
        const badChecksum =
          broken.slice(0, -1) + String.fromCharCode(broken.charCodeAt(broken.length - 1) ^ 1)
        expect(() => parseBackup(format + ':' + amount + ':' + btoa(badChecksum))).toThrow()
        expect(() => parseBackup(format + ':' + (Number(amount) - 1) + ':' + encoded)).toThrow()
        expect(() => parseBackup(format + ':99999999:' + encoded)).toThrow()
        expect(() => parseBackup(format + ':' + (Number(amount) + 1) + ':' + encoded)).toThrow()
      },
    ),
    { numRuns: 40 },
  )
})

it('空间完全不足或压缩期间其他窗口保存时不覆盖主库', async () => {
  await fc.assert(
    fc.property(fc.boolean(), fc.string(), (changed, text) => {
      const { library, document, storage, data } = fixture()
      document.code = '现有内容'.repeat(500) + text
      const source = saveLibrary(storage, library)
      document.code = '用户的新草稿'
      const limited = {
        ...storage,
        setItem() {
          if (changed) data.set(LIBRARY_KEY, '来自另一页')
          throw new DOMException('full', 'QuotaExceededError')
        },
      }
      expect(() => saveLibrary(limited, library, { source, valid: true })).toThrow(
        changed ? LibraryConflict : DOMException,
      )
      expect(data.get(LIBRARY_KEY)).toBe(changed ? '来自另一页' : source)
      expect(document.code).toBe('用户的新草稿')
    }),
    { numRuns: 30 },
  )
})

it('压缩加上编码反而更大时，不反复尝试写入，不动上次备份', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 0, max: 19999 }), (n) => {
      const { library, document, storage, data } = fixture()
      document.code = Array.from({ length: 13000 }, (_, i) =>
        String.fromCharCode(0x4e00 + ((i * 7919 + n) % 20000)),
      ).join('')
      const source = saveLibrary(storage, library)
      data.set(BACKUP_KEY, '原备份')
      document.title = '改名'
      let writes = 0
      const limited = {
        ...storage,
        setItem() {
          writes++
          throw new DOMException('full', 'QuotaExceededError')
        },
      }
      expect(() => saveLibrary(limited, library, { source, valid: true })).toThrow(DOMException)
      expect(writes).toBe(1)
      expect(data.get(LIBRARY_KEY)).toBe(source)
      expect(data.get(BACKUP_KEY)).toBe('原备份')
    }),
    { numRuns: 12 },
  )
})

it('发布后读回其他标签的数据时不报告保存成功', () => {
  fc.assert(fc.property(fc.string(), code => {
    const { storage, library, data } = fixture()
    const remote = JSON.stringify({ ...library, documents: [{ ...library.documents[0], code: 'remote:' + code }] })
    expect(() => saveLibrary({
      ...storage,
      setItem(key, value) {
        storage.setItem(key, value)
        if (key === LIBRARY_KEY) data.set(key, remote)
      },
    }, library)).toThrow(LibraryConflict)
    expect(data.get(LIBRARY_KEY)).toBe(remote)
  }))
})

it('旧文档保持标准，手绘排版随文档往返', () => {
  const original = createWorkDocument(content, '画风')
  expect(original.settings.nodeSizing.look).toBeUndefined()
  original.settings.nodeSizing.look = 'handDrawn'
  const restored = importWorkDocument(serializeWorkDocument(original))
  expect(restored.settings.nodeSizing.look).toBe('handDrawn')
  expect(restored.code).toBe(original.code)
})

it('排版引擎随文档导出与导入保留', () => {
  const original = createWorkDocument(content, '排版')
  original.settings.nodeSizing.engine = 'elk'
  const restored = importWorkDocument(serializeWorkDocument(original))
  expect(restored.settings.nodeSizing.engine).toBe('elk')
  expect(restored.code).toBe(original.code)
})

it('names a flow from its first step without splitting a Unicode character', () => {
  expect(flowDocumentTitle('  ')).toBe('我的流程图')
  expect(flowDocumentTitle('发起差旅报销')).toBe('报销流程图')
  expect(flowDocumentTitle('  检查库存 ')).toBe('检查库存流程图')
  expect(flowDocumentTitle('收'.repeat(31) + '📋资料')).toBe('收'.repeat(31) + '📋流程图')
})
