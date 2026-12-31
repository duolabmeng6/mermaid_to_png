import * as fc from 'fast-check'
import { searchDocuments } from '../utils/workDocuments'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, h, nextTick, ref, toRaw } from 'vue'
import { diagramRef, linkAnchor } from '../utils/documentLinks'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import { useWorkDocuments } from './useWorkDocuments'
import {
  LIBRARY_KEY,
  BACKUP_KEY,
  createWorkDocument,
  parseLibrary,
  serializeWorkDocument,
  type DocumentContent,
  type WorkDocument,
} from '../utils/workDocuments'
import { readDiagramAppearance } from '../utils/diagramAppearance'

type Host = { type: string; text: string; props: Record<string, any>; children: Host[]; parent: Host | null }
const node = (type: string): Host => ({ type, text: '', props: {}, children: [], parent: null })
const renderer = createRenderer<Host, Host>({
  createElement: node,
  createText: (text) => ({ ...node('#text'), text }),
  createComment: (text) => ({ ...node('#comment'), text }),
  setText: (node, text) => {
    node.text = text
  },
  setElementText: (node, text) => {
    node.text = text
    node.children = []
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
  patchProp: (node, key, _old, value) => {
    node.props[key] = value
  },
  insert: (node, parent, anchor) => {
    if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
    node.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
  },
  remove: (node) => {
    if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
  },
})
const initial: DocumentContent = {
  code: 'mindmap\n  初始内容',
  settings: {
    theme: 'default',
    layout: 'source',
    nodeSizing: readDiagramAppearance(null),
    background: 'theme',
    pngScale: 3,
    pngPadding: 32,
  },
}
let cleanup = () => {}
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function find(root: Host, predicate: (node: Host) => boolean): Host | undefined {
  if (predicate(root)) return root
  for (const child of root.children) {
    const match = find(child, predicate)
    if (match) return match
  }
}
async function setup(existing?: string, backup?: string, locks?: unknown, blockStorage = false, firstVisit = false) {
  vi.useFakeTimers()
  const data = new Map<string, string>()
  if (existing !== undefined) data.set(LIBRARY_KEY, existing)
  if (backup !== undefined) data.set(BACKUP_KEY, backup)
  const events: Record<string, (event: any) => void> = {}
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => {
      if (blockStorage) throw new DOMException('Denied', 'SecurityError')
      return data.get(key) ?? null
    },
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  })
  vi.stubGlobal('window', {
    navigator: { locks },
    setTimeout,
    clearTimeout,
    addEventListener: (name: string, fn: any) => {
      events[name] = fn
    },
    removeEventListener: (name: string) => {
      delete events[name]
    },
  })
  const content = ref<DocumentContent>(structuredClone(initial))
  const loaded = ref('')
  const root = node('root')
  let controls!: ReturnType<typeof useWorkDocuments>
  const app = renderer.createApp(
    defineComponent({
      setup: () => {
        const documents = useWorkDocuments(content, ref(false), document => {
          loaded.value = document.id
          content.value = { code: document.code, settings: document.settings }
        }, firstVisit)
        controls = documents
        return () =>
          h('select', {
            onChange: (event: { target: { value: string } }) => documents.selectDocument(event.target.value),
          })
      },
    }),
  )
  app.mount(root)
  cleanup = () => app.unmount()
  await nextTick()
  return { content, root, loaded, saved: controls.saved, data, events, controls }
}

describe('首次导入的示例生命周期', () => {
  const choose = (source: string) => ({
    target: { files: [new File([source], '我的图表.mmd')], value: '' },
  }) as unknown as Event
  it('浏览不占用本地文档，手动保存示例后按普通文档保留', async () => {
    const { controls, data } = await setup(undefined, undefined, undefined, false, true)
    const sample = controls.active.value!
    expect(controls.listedLibrary.value.documents).toHaveLength(0)
    expect(data.has(LIBRARY_KEY)).toBe(false)
    expect(await controls.saveNow()).toBe(true)
    expect(controls.listedLibrary.value.documents).toEqual([sample])
    expect(await controls.importDocument(choose('graph TD\nA --> B'))).toBe(true)
    const saved = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(saved.documents.map(doc => doc.code)).toEqual([initial.code,'graph TD\nA --> B'])
  })
  it.each([initial.code, 'flowchart LR\nS[申请] --> F[打款]'])('导入时不把临时样例当成已有文件或占用文件名', async code => {
    const { controls, data } = await setup(undefined, undefined, undefined, false, true)
    const demo = controls.active.value!.id
    expect(await controls.importDocument(choose(code))).toBe(true)
    const parsed = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(parsed.documents).toHaveLength(1)
    expect(parsed.documents[0]).toMatchObject({ title:'我的图表', code })
    expect(parsed.activeId).not.toBe(demo)
  })
  it('文件读取中编辑过同名示例，保留两份', async () => {
    const { controls, content, data } = await setup(undefined, undefined, undefined, false, true)
    const pending = controls.importDocument(choose('flowchart LR\nA --> B'))
    content.value.code = 'flowchart LR\nS[用户编辑过]'
    expect(await pending).toBe(true)
    const { documents } = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(documents).toHaveLength(2)
    expect(documents[0]).toMatchObject({title:'我的图表', code:'flowchart LR\nS[用户编辑过]'})
    expect(documents[1].title).not.toBe('我的图表')
  })
  it('首次合并文档库直接进入导入的活动文档，不把系统示例保存在回收站', async () => {
    const { controls } = await setup(undefined, undefined, undefined, false, true)
    const second = createWorkDocument({ ...initial, code:'flowchart LR\nA --> X' },'新增')
    const library = { version:1 as const, documents:[second], activeId:second.id }
    expect(await controls.importAll({library,exportedAt:new Date().toISOString()},'merge')).toBe(true)
    expect(controls.library.value.documents).toHaveLength(1)
    expect(controls.active.value?.code).toBe(second.code)
    expect(controls.library.value.trash ?? []).toHaveLength(0)
  })
})

describe('自动命名', () => {
  it('本地文字转换与命名一起保存，同名时编号，手动命名和待上传文档保持原名', async () => {
    const { controls, content } = await setup()
    const convert = async (account?: string) => {
      await controls.newDocument('未命名文档', 'blank', account, true)
      content.value.code = '提交报销 → 核对'
      await nextTick()
      const id = controls.active.value!.id
      expect(await controls.revise(id, content.value.code, '文字转换前', 'flowchart TD\nA --> B', '报销流程图')).toBe(true)
      return controls.active.value!.title
    }
    await controls.rename(controls.active.value!.id, '报销流程图')
    expect(await convert()).toBe('报销流程图 2')
    await controls.rename(controls.active.value!.id, '我的图表')
    expect(await controls.revise(controls.active.value!.id, content.value.code, '文字转换前', 'graph TD\nB --> C', '退款流程图')).toBe(true)
    expect(controls.active.value!.title).toBe('我的图表')
    expect(await convert('a'.repeat(64))).toBe('未命名文档')
  })
  const map = (title: string) => 'mindmap\n  root(("' + title + '"))\n    交通费'
  it('欢迎页临时示例跟随中心文字并记住手动名称，手动改回占位名也不覆盖', async () => {
    const { controls, content, data } = await setup(undefined, undefined, undefined, false, true)
    content.value.code = map('中心主题')
    await nextTick()
    expect(controls.active.value?.title).toBe('我的图表')
    content.value.code = map('出差报销指南')
    await nextTick()
    expect(controls.active.value?.title).toBe('出差报销指南')
    content.value.code = map('报销（定稿）')
    await controls.saveNow()
    const read = () => parseLibrary(data.get(LIBRARY_KEY)!).documents[0]
    expect(read()).toMatchObject({ title: '报销（定稿）', titleMode: 'auto' })
    await controls.rename(controls.active.value!.id, '我的图表')
    content.value.code = map('新主题')
    await controls.saveNow()
    expect(read()).toMatchObject({ title: '我的图表', titleMode: 'manual' })
    expect(serializeWorkDocument(read())).not.toContain('titleMode')
  })
  it('新建未命名脑图避开同名文档，改分支不重新取名', async () => {
    const { controls, content } = await setup()
    await controls.rename(controls.active.value!.id, '报销')
    expect(await controls.newDocument('未命名文档', 'mindmap', undefined, true)).toBe(true)
    content.value.code = map('报销')
    await nextTick()
    expect(controls.active.value?.title).toBe('报销 2')
    await controls.rename(controls.library.value.documents[0].id, '其他')
    content.value.code += '\n    住宿费'
    await nextTick()
    expect(controls.active.value?.title).toBe('报销 2')
    content.value.code = map('差旅')
    await nextTick()
    expect(controls.active.value?.title).toBe('差旅')
  })
  it('不重命名旧文档、创建时手填名称或正在等待上传的文档', async () => {
    const saved = createWorkDocument(initial, '我的图表')
    const { controls, content } = await setup(JSON.stringify({ version: 1, documents: [saved], activeId: saved.id }))
    content.value.code = map('差旅')
    await nextTick()
    expect(controls.active.value?.title).toBe('我的图表')
    await controls.newDocument('自定义名称', 'mindmap')
    content.value.code = map('报销')
    await nextTick()
    expect(controls.active.value?.title).toBe('自定义名称')
    await controls.newDocument('未命名文档', 'mindmap', 'a'.repeat(64), true)
    content.value.code = map('入职')
    await nextTick()
    expect(controls.active.value?.title).toBe('未命名文档')
  })
})

describe('按文档接收标签页变更', () => {
  async function pair() {
    const a = createWorkDocument(initial, 'A')
    const b = createWorkDocument(initial, 'B')
    const input = { version: 1, documents: [a, b], activeId: a.id }
    const test = await setup(JSON.stringify(input))
    function publish(notify: boolean) {
      const source = JSON.stringify(input)
      test.data.set(LIBRARY_KEY, source)
      if (notify) test.events.storage({ key: LIBRARY_KEY, newValue: source })
    }
    return { ...test, input, a, b, publish }
  }
  it.each([false, true])('另页切换和写入另一份稿不打断本页输入，已收到通知 %s', async notify => {
    const { controls, content, input, b, a, publish, data } = await pair()
    content.value.code = '我的修改'
    await nextTick()
    input.activeId = b.id
    b.code = '远端修改'
    publish(notify)
    expect(await controls.saveNow()).toBe(true)
    expect(controls.active.value?.id).toBe(a.id)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents.map(d => d.code)).toEqual(['我的修改', '远端修改'])
  })
  it.each([false, true])('保存时重新核对另一页改过的标题，不阻止仅正文变化的改名，已收到通知 %s', async notify => {
    const { controls, b, publish, data } = await pair()
    b.title = '新版标题'
    publish(notify)
    expect(await controls.rename(b.id, '我的标题', 'B')).toBe(false)
    expect(controls.findDocument(b.id)?.title).toBe('新版标题')
    b.code = '新版正文'
    publish(notify)
    expect(await controls.rename(b.id, '我的标题', '新版标题')).toBe(true)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents[1]).toMatchObject({ title: '我的标题', code: '新版正文' })
  })
  it('空闲时跟进活动文档，冲突对比后再次发生写入需要重新核对', async () => {
    const { controls, content, publish, a, data } = await pair()
    a.code = '来自另一页'
    publish(true)
    expect(content.value.code).toBe(a.code)
    content.value.code = '这是草稿'
    await nextTick()
    a.code = '又一次更新'
    publish(true)
    const decision = controls.tabConflict.value!
    a.code = '最终更新'
    publish(false)
    expect(await controls.keepBothTabs(decision)).toBe(false)
    expect(controls.tabConflict.value?.other?.code).toBe(a.code)
    expect(await controls.keepBothTabs(controls.tabConflict.value!)).toBe(true)
    const stored = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(stored.documents[0].code).toBe('最终更新')
    expect(stored.documents[2]).toMatchObject({ title: 'A 本页副本', code: '这是草稿' })
    expect(stored.activeId).toBe(stored.documents[2].id)
    expect(controls.tabConflict.value).toBeUndefined()
  })
})

describe('WebDAV 与本地写入的交错', () => {
  it('上传回执和确认仍要加锁，等待期间文档按钮保持可用，过期的确认不能覆盖新目标', async () => {
    const request = vi.fn(async (_: string, _options: unknown, run: (lock: object) => unknown) => run({}))
    const { controls, data } = await setup(undefined, undefined, { request })
    const doc = controls.active.value!
    const sent = serializeWorkDocument(doc)
    const account = '1'.repeat(64)
    const receipt = { name: 'demo.md', digest: 'a'.repeat(64) }
    const link = { ...receipt, account, syncedAt: new Date().toISOString(), auto: true, dirty: false }
    const created = controls.applySync(doc.id, undefined, { kind: 'created', account, receipt })
    expect(controls.writing.value).toBe(false)
    expect(await created).toBe(true)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents[0].uploadReceipt).toEqual(receipt)
    const ack = { kind: 'ack' as const, link, sent, pendingUpload: account }
    expect(await controls.applySync(doc.id, undefined, { ...ack, link: { ...link, digest: 'b'.repeat(64) } })).toBe(false)
    const accepted = controls.applySync(doc.id, undefined, ack)
    expect(controls.writing.value).toBe(false)
    expect(await accepted).toBe(true)
    expect(controls.active.value!.sync).toEqual(link)
    expect(controls.active.value!.uploadReceipt).toBeUndefined()
    expect(request).toHaveBeenCalledTimes(4)
  })

  async function linked() {
    const test = await setup()
    const doc = test.controls.active.value!
    const link = { account: '1'.repeat(64), name: 'demo.md', digest: 'a'.repeat(64),
      syncedAt: new Date().toISOString(), auto: true, dirty: false }
    const sent = serializeWorkDocument(doc)
    expect(await test.controls.applySync(doc.id, undefined, { kind: 'ack', link, sent })).toBe(true)
    return { ...test, id: doc.id, link, sent }
  }

  it('保留同一轮编辑和跨文档改名，导入响应式副本后整库仍能直接克隆', async () => {
    const { controls, content, data, id } = await linked()
    const source = controls.active.value!
    // A file selected for import can be held by a reactive UI.
    const file = ref(createWorkDocument(initial, '明细'))
    expect(await controls.resolveImport(file.value, id, true, false)).toBe(true)
    const current = controls.active.value!
    expect(current.id).not.toBe(id)
    const snapshot = () => structuredClone(toRaw(controls.library.value))
    const before = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(snapshot().documents).toEqual(before.documents)
    const previous = before.documents.find(d => d.id === id)!
    expect(previous.title).toBe(source.title)
    content.value.code = 'flowchart LR\nA[填写电子发票] --> B[提交]'
    expect(await controls.rename(id, '总部报销')).toBe(true)
    expect(snapshot().documents).toEqual(parseLibrary(data.get(LIBRARY_KEY)!).documents)
    expect(snapshot().documents.find(d => d.id === id)).toMatchObject({ title: '总部报销', sync: { dirty: true } })
    expect(snapshot().documents.find(d => d.id === current.id)?.code).toBe(content.value.code)
    expect(await controls.revise(current.id, content.value.code, '替换前', 'flowchart LR\nA[归档]')).toBe(true)
    expect(await controls.clearDocuments()).toBe(true)
    expect(snapshot().trash).toHaveLength(2)
    expect(await controls.restoreDocument(id)).toBe(true)
    expect(snapshot().documents.at(-1)?.restoreHint?.name).toBe('demo.md')
    expect(await controls.emptyTrash()).toBe(true)
    expect(snapshot().trash).toHaveLength(0)
    expect(snapshot().documents.at(-1)?.title).toBe('总部报销')
  })

  it('替换时在同一次本地写入中保留原稿，云端与整库备份均不携带历史', async () => {
    const { controls, content, data, id } = await linked()
    const original = content.value.code
    expect(await controls.revise(id, original, '清空前', '')).toBe(true)
    expect(content.value.code).toBe('')
    const local = parseLibrary(data.get(LIBRARY_KEY)!).documents[0]
    expect(local.sync?.dirty).toBe(true)
    expect(local.revisions?.[0].code).toBe(original)
    expect(serializeWorkDocument(local)).not.toContain('初始内容')
    const { serializeLibraryFile } = await import('../utils/libraryFile')
    expect(serializeLibraryFile(controls.library.value)).not.toContain('初始内容')
    expect(await controls.revise(id, original, '过期', '不应写入')).toBe(false)
    for (let i = 0; i < 12; i++) await controls.revise(id, content.value.code, '替换前', '版本' + i)
    expect(controls.active.value?.revisions?.map(item => item.code)).toEqual(
      Array.from({ length: 8 }, (_, i) => '版本' + (10 - i)))
  })

  it('表格与 SOP 草稿一次保存，默认不进入单份导出、迁移包或云端', async () => {
    const { controls, data } = await setup()
    const code = 'flowchart TD\n N1["报销"] --> N2["完成"]'
    const sop = [{ nodeId: 'N1', label: '报销', owner: '周女士', description: '时限：本周五' }]
    const writes = vi.spyOn(localStorage, 'setItem')
    expect(await controls.createFromDiagram(code, '区域报销', { sop })).toBe(true)
    expect(writes.mock.calls.filter(([key]) => key === LIBRARY_KEY)).toHaveLength(1)
    const saved = parseLibrary(data.get(LIBRARY_KEY)!)
    const file = saved.documents.find(doc => doc.id === saved.activeId)!
    expect(file).toMatchObject({ code, sopDrafts: [{ diagram: diagramRef(extractMermaidBlocks(code), 0), rows: sop }] })
    const { serializeLibraryFile } = await import('../utils/libraryFile')
    const { splitDocument } = await import('../utils/davMarkdown')
    const single = serializeWorkDocument(file)
    for (const output of [serializeLibraryFile(saved), single, JSON.stringify(splitDocument(single))])
      expect(output).not.toMatch(/周女士|本周五/)
  })

  it('恢复点在本页原位保存，失败时保留上次可用版和当前草稿', async () => {
    const { controls, data, content } = await setup()
    const library = controls.library.value
    const { id, code } = controls.active.value!
    const item = { index: 0, count: 1, title: null, code }
    expect(await controls.rememberRecovery(id, code, item)).toBe(true)
    expect(controls.library.value).toBe(library)
    const set = localStorage.setItem
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === LIBRARY_KEY && value.includes('超额检查点')) throw new DOMException('Full', 'QuotaExceededError')
      set(key, value)
    })
    const draft = 'flowchart TD\nA[未完成'
    content.value = { ...initial, code: draft }
    await nextTick()
    expect(await controls.rememberRecovery(id, draft, { ...item, code: 'graph LR\nA[超额检查点]' })).toBe(false)
    expect(controls.active.value?.recovery).toEqual([item])
    expect(JSON.parse(data.get(LIBRARY_KEY)!).documents[0]).toMatchObject({ code: draft, recovery: [item] })
  })

  it.each(['WebDAV', '标签页'])('%s 冲突保留两份，副本带本机工作记录，篇内跳转指向副本', async kind => {
    const code = ['# 申请', '```mermaid', 'flowchart TD', 'A[申请] --> B[复核]', '```',
      '# 补交', '```mermaid', 'flowchart TD', 'C[补交] --> D[重审]', '```'].join('\n')
    const local = createWorkDocument({ ...initial, code }, '报销')
    const rules = createWorkDocument(initial, '细则')
    const blocks = extractMermaidBlocks(code)
    const diagram = diagramRef(blocks, 0)
    local.links = [
      { id:'a', diagram, label:'申请', key:'f:A', target:rules.id, page:diagramRef(extractMermaidBlocks(initial.code), 0) },
      { id:'b', diagram, label:'复核', key:'f:B', target:local.id, page:diagramRef(blocks, 1) },
    ]
    local.sopDrafts = [{ id:'draft', diagram, purpose:'本机报销分工', rows:[] }]
    local.scenarios = [{ id:'run', name:'常规报销', diagram:0, start:'A', path:['步骤'] }]
    const link = { account:'1'.repeat(64), name:'报销.md', digest:'a'.repeat(64),
      syncedAt:new Date().toISOString(), auto:true, dirty:false }
    local.sync = link
    const library = { version:1, documents:[local, rules], activeId:local.id }
    const { controls, content, data, events } = await setup(JSON.stringify(library))
    content.value.code = code.replace('申请]', '本机申请]')
    await nextTick()
    const incoming = createWorkDocument({ ...initial, code:'flowchart TD\nE[异地新稿]' }, '异地版')
    if (kind === 'WebDAV') {
      const sent = serializeWorkDocument(controls.active.value!)
      expect(await controls.applySync(local.id, { ...link, dirty:true },
        { kind:'pull', link, expected:sent, incoming, keepBoth:true })).toBe(true)
    } else {
      const source = JSON.stringify({ ...library, documents:[{ ...incoming, id:local.id }, rules] })
      data.set(LIBRARY_KEY, source)
      events.storage({ key:LIBRARY_KEY, newValue:source })
      expect(await controls.keepBothTabs(controls.tabConflict.value!)).toBe(true)
    }
    const saved = parseLibrary(data.get(LIBRARY_KEY)!)
    const [updated, , copy] = saved.documents
    expect(updated.code).toBe(incoming.code)
    expect(copy.id).toBe(saved.activeId)
    expect(copy.sync).toBeUndefined()
    expect(copy.code).toContain('本机申请')
    expect(copy.sopDrafts?.[0].purpose).toBe('本机报销分工')
    expect(copy.scenarios?.[0].name).toBe('常规报销')
    expect(copy.links?.map(l => l.target)).toEqual([rules.id, copy.id])
    expect(serializeWorkDocument(copy)).not.toMatch(/本机报销分工|常规报销|links/)
  })

  it('SOP 草稿只在本机保存，拒绝过期写入，不随上传、复制或迁移导出', async () => {
    const { controls, data, id, sent } = await linked()
    const diagram = diagramRef(extractMermaidBlocks(initial.code), 0)
    const draft = { diagram, id: 'draft1', purpose:'私有操作草稿', rows:[] }
    expect(await controls.updateSopDraft(id, initial.code, 0, undefined, draft)).toBe(true)
    expect(await controls.updateSopDraft(id, initial.code, 0, undefined, { ...draft, id:'draft2' })).toBe(false)
    expect(await controls.updateSopDraft(id, initial.code + '旧版', 0, draft.id)).toBe(false)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents[0].sopDrafts).toEqual([draft])
    expect(serializeWorkDocument(controls.active.value!)).toBe(sent)
    expect(controls.active.value?.sync?.dirty).toBe(false)
    const { serializeLibraryFile } = await import('../utils/libraryFile')
    expect(serializeLibraryFile(controls.library.value, true, true)).not.toContain('私有操作草稿')
    expect(await controls.duplicate(id)).toBe(true)
    expect(controls.active.value?.sopDrafts).toBeUndefined()
    expect(await controls.selectDocument(id)).toBe(true)
    expect(await controls.updateSopDraft(id, initial.code, 0, draft.id)).toBe(true)
    expect(controls.active.value?.sopDrafts).toBeUndefined()
  })

  it('只剩正文的空间时，SOP 草稿写入失败仍会保存最新流程', async () => {
    const { controls, data, content, id } = await linked()
    const code = 'flowchart LR\nA[提交报销] --> B[财务核对]'
    content.value.code = code
    const draft = { id:'draft1', diagram:diagramRef(extractMermaidBlocks(code), 0), purpose:'核对发票', rows:[] }
    const write = localStorage.setItem
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === LIBRARY_KEY && value.includes('"sopDrafts"')) throw new DOMException('Full', 'QuotaExceededError')
      write(key, value)
    })
    expect(await controls.updateSopDraft(id, code, 0, undefined, draft)).toBe(false)
    const stored = parseLibrary(data.get(LIBRARY_KEY)!).documents.find(doc => doc.id === id)!
    expect(stored.code).toBe(code)
    expect(stored.sync?.dirty).toBe(true)
    expect(stored.sopDrafts).toBeUndefined()
    expect(controls.active.value?.sopDrafts).toBeUndefined()
  })

  it('关联和演练仅属于本地，下载更新后仍保留，过期或无效的更改不能覆盖关联', async () => {
    const { controls, id, link, sent } = await linked()
    const code = 'flowchart LR\nB[付款]'
    await controls.createFromDiagram(code)
    const target = controls.active.value!.id
    expect(await controls.selectDocument(id)).toBe(true)
    const association = {
      ...linkAnchor(initial.code,'node_0')!, diagram:diagramRef(extractMermaidBlocks(initial.code),0),
      id:'local-link', target, page:diagramRef(extractMermaidBlocks(code),0),
    }
    expect(await controls.updateLink(id,initial.code,undefined,{...association,target:id})).toBe(false)
    expect(await controls.updateLink(id,initial.code,undefined,association)).toBe(true)
    expect(await controls.updateLink(id,initial.code,undefined,association)).toBe(false)
    expect(await controls.updateLink(id,initial.code,{...association,target:'changed'})).toBe(false)
    const scenario = { id:'saved',name:'演练',diagram:0,start:'A',path:['step'] }
    expect(await controls.updateScenario(id,initial.code,scenario)).toBe(true)
    expect(serializeWorkDocument(controls.active.value!)).toBe(sent)
    expect(controls.active.value?.sync?.dirty).toBe(false)
    const incoming = createWorkDocument({ ...initial, code:'mindmap\n  初始内容\n    复核' },'下载后')
    expect(await controls.applySync(id,link,{kind:'pull',link,incoming,expected:sent,keepBoth:false})).toBe(true)
    expect(controls.active.value?.links?.[0].target).toBe(target)
    expect(controls.active.value?.scenarios).toEqual([scenario])
    expect(await controls.updateLink(id,initial.code,association)).toBe(false)
    expect(await controls.updateLink(id,incoming.code,controls.active.value!.links![0])).toBe(true)
    expect(controls.active.value?.links).toBeUndefined()
  })

  it('子流程演练只记录到对应文档，过期路径不会覆盖修改，父文档保持打开', async () => {
    const { controls, id, sent } = await linked()
    const code = 'flowchart TD\nA[查验] --> B[签字]'
    await controls.createFromDiagram(code)
    const child = controls.active.value!.id
    expect(await controls.selectDocument(id)).toBe(true)
    const scenario = { id:'detail', name:'通过', diagram:0, start:'A', path:['sign'] }
    expect(await controls.updateScenario(child,code + '过期',scenario)).toBe(false)
    expect(await controls.updateScenario(child,code,scenario)).toBe(true)
    expect(controls.findDocument(child)?.scenarios).toEqual([scenario])
    expect(controls.active.value!.scenarios).toBeUndefined()
    expect(controls.active.value!.id).toBe(id)
    expect(serializeWorkDocument(controls.active.value!)).toBe(sent)
    expect(await controls.updateScenario(child,code,scenario.id)).toBe(true)
    expect(controls.findDocument(child)?.scenarios).toBeUndefined()
    expect(controls.active.value!.id).toBe(id)
  })

  it('收到远端版本后仍能从本地历史取回原稿', async () => {
    const { controls, content, id, link, sent } = await linked()
    expect(await controls.revise(id, initial.code, '手动保存')).toBe(true)
    const incoming = createWorkDocument({ ...initial, code: 'flowchart LR\nA --> B' }, '新图')
    expect(await controls.applySync(id, link, { kind: 'pull', link, incoming, expected: sent, keepBoth: false })).toBe(true)
    expect(content.value.code).toBe(incoming.code)
    expect(controls.active.value?.revisions?.[0].code).toBe(initial.code)
  })

  it('键盘删光的草稿只在本地留版，等恢复输入或明确确认后才允许同步', async () => {
    const { controls, content, data, id, link } = await linked()
    content.value.code = '  \n'
    expect(await controls.saveNow()).toBe(true)
    const local = parseLibrary(data.get(LIBRARY_KEY)!).documents[0]
    expect(local.sync?.holdEmpty).toBe(true)
    expect(local.revisions?.[0].code).toBe(initial.code)
    expect(serializeWorkDocument(local)).not.toContain('holdEmpty')
    content.value.code = '已经继续输入'
    expect(await controls.applySync(id, link, { kind: 'confirmEmpty' })).toBe(false)
    expect(controls.active.value?.sync?.holdEmpty).toBeUndefined()
    content.value.code = ''
    await nextTick()
    expect(await controls.applySync(id, link, { kind: 'confirmEmpty' })).toBe(true)
    expect(controls.active.value?.sync?.holdEmpty).toBeUndefined()
  })

  it('正在同步时用户删光内容，旧请求完成后仍需确认空稿', async () => {
    const { controls, content, id, link, sent } = await linked()
    content.value.code = ''
    expect(await controls.applySync(id, link, { kind: 'ack', link, sent })).toBe(true)
    expect(controls.active.value?.sync?.holdEmpty).toBe(true)
    expect(controls.active.value?.sync?.dirty).toBe(true)
  })

  it('子流程和节点关联同一次提交，空间不足时不留下空文档或改写已有关系', async () => {
    const { controls, id } = await linked()
    const child = createWorkDocument({ ...initial,code:'flowchart TD\nB[审批]' },'审批明细')
    const link = {
      ...linkAnchor(initial.code,'node_0')!, diagram:diagramRef(extractMermaidBlocks(initial.code),0),
      id:'first', target:child.id, page:diagramRef(extractMermaidBlocks(child.code),0),
    }
    expect(await controls.updateLink(id,initial.code,undefined,link,child)).toBe(true)
    const count = controls.library.value.documents.length
    const second = createWorkDocument(child,'新的明细')
    vi.spyOn(localStorage,'setItem').mockImplementation(() => { throw new DOMException('','QuotaExceededError') })
    expect(await controls.updateLink(id,initial.code,link,{...link,target:second.id},second)).toBe(false)
    expect(controls.findDocument(second.id)).toBeUndefined()
    expect(controls.library.value.documents.length).toBe(count)
    expect(controls.active.value?.links?.[0].target).toBe(child.id)
    expect(controls.active.value?.sync?.dirty).toBe(false)
  })

  it('空间不足时清空操作中止，原稿和关联状态不变', async () => {
    const { controls, content, id } = await linked()
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError') })
    expect(await controls.revise(id, content.value.code, '清空前', '')).toBe(false)
    expect(controls.active.value?.code).toBe(initial.code)
    expect(controls.active.value?.sync?.dirty).toBe(false)
    expect(content.value.code).toBe(initial.code)
    expect(controls.status.value).toContain('空间不足')
  })

  async function pendingUpload() {
    const test = await linked()
    test.content.value.code = '已存本地，等待上传'
    await nextTick()
    await test.controls.saveNow()
    const incoming = parseLibrary(test.data.get(LIBRARY_KEY)!)
    const doc = incoming.documents[0]
    doc.sync = { ...test.link, digest: 'b'.repeat(64), dirty: false }
    function receive() {
      const source = JSON.stringify(incoming)
      test.data.set(LIBRARY_KEY, source)
      test.events.storage({ key: LIBRARY_KEY, newValue: source })
    }
    return { ...test, doc, incoming, receive }
  }

  it('另一标签仅确认上传成功时保留当前编辑器，并用新的版本继续保存', async () => {
    const { controls, content, doc, id, data, receive } = await pendingUpload()
    const editor = content.value
    receive()
    expect(content.value).toBe(editor)
    expect(controls.confirmedInOtherTab.value).toEqual([id])
    expect(controls.active.value?.sync).toEqual(doc.sync)
    content.value.code = '后续输入'
    await nextTick()
    expect(await controls.saveNow()).toBe(true)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents[0]).toMatchObject({
      code: '后续输入', sync: { digest: doc.sync!.digest, dirty: true },
    })
  })

  it('恢复同步时能在 storage 事件到达前识别另一标签已写入的确认', async () => {
    const { controls, id, doc, data, incoming, receive } = await pendingUpload()
    data.set(LIBRARY_KEY, JSON.stringify(incoming))
    const write = vi.spyOn(localStorage, 'setItem')
    expect(await controls.saveNow()).toBe(true)
    expect(controls.confirmedInOtherTab.value).toEqual([id])
    expect(controls.active.value?.sync).toEqual(doc.sync)
    receive()
    expect(controls.status.value).toBe('已保存')
    expect(write).not.toHaveBeenCalled()
  })

  it('重启后跳过原样保存，立即保存尚未触发监听器的输入时仍要写入', async () => {
    const doc = createWorkDocument(initial)
    const source = JSON.stringify({ version: 1, activeId: doc.id, documents: [doc] })
    const { controls, content, data } = await setup(source)
    const write = vi.spyOn(localStorage, 'setItem')
    expect(await controls.saveNow()).toBe(true)
    expect(write).not.toHaveBeenCalled()
    content.value.code = '刚写入的草稿'
    expect(await controls.saveNow()).toBe(true)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents[0].code).toBe('刚写入的草稿')
  })

  it('同步前发现其他标签已先改稿但尚未收到事件时拒绝继续写入', async () => {
    const { controls, data, incoming, doc } = await pendingUpload()
    doc.code = '另一页的本地修改'
    const changed = JSON.stringify(incoming)
    data.set(LIBRARY_KEY, changed)
    expect(await controls.saveNow()).toBe(false)
    expect(controls.status.value).toContain('其他标签页')
    expect(controls.active.value?.code).toBe('已存本地，等待上传')
    expect(data.get(LIBRARY_KEY)).toBe(changed)
  })

  it.each(['源码', '标题', '出图设置', '账号', '文件名', '自动上传', '回收站', '本页未保存'])(
    '其他标签确认上传时还有%s变化，仍然保护本页草稿', async field => {
      const { controls, content, data, doc, incoming, receive } = await pendingUpload()
      switch (field) {
        case '源码': doc.code += '改动'; break
        case '标题': doc.title += '改动'; break
        case '出图设置': doc.settings.theme = 'dark'; break
        case '账号': doc.sync!.account = 'c'.repeat(64); break
        case '文件名': doc.sync!.name = 'other.md'; break
        case '自动上传': doc.sync!.auto = false; break
        case '回收站': incoming.trash = [createWorkDocument(initial)]; break
        case '本页未保存': content.value.code = '我的草稿'; await nextTick(); break
      }
      const draft = content.value.code
      receive()
      expect(controls.confirmedInOtherTab.value).toEqual([])
      expect(controls.status.value).toContain('其他标签页')
      expect(content.value.code).toBe(draft)
      expect(await controls.saveNow()).toBe(false)
      expect(data.get(LIBRARY_KEY)).toBe(JSON.stringify(incoming))
    })

  it('旧请求成功不能消除上传期间继续输入的待同步标记，也不能覆盖后来输入', async () => {
    const { controls, id, content, link, sent, data } = await linked()
    content.value.code = '继续打字'
    const next = { ...link, digest: 'b'.repeat(64) }
    const incoming = createWorkDocument(initial)
    expect(await controls.applySync(id, link, { kind: 'pull', incoming, link: next, expected: sent, keepBoth: false })).toBe(false)
    expect(await controls.applySync(id, link, { kind: 'ack', sent, link: next })).toBe(true)
    const doc = parseLibrary(data.get(LIBRARY_KEY)!).documents[0]
    expect(doc.code).toBe('继续打字')
    expect(doc.sync).toEqual({ ...next, dirty: true })
    expect(await controls.applySync(id, link, { kind: 'ack', sent, link })).toBe(false)
  })

  it('解除关联、取消或关闭自动上传后，晚到的请求不能重新启用它', async () => {
    const { controls, id, link, sent } = await linked()
    expect(await controls.applySync(id, link, { kind: 'unlink' }, AbortSignal.abort())).toBe(false)
    expect(await controls.applySync(id, link, { kind: 'auto', enabled: false })).toBe(true)
    expect(await controls.applySync(id, link, { kind: 'ack', sent, link })).toBe(false)
    expect(controls.active.value?.sync?.auto).toBe(false)
    expect(await controls.applySync(id, { ...link, auto: false }, { kind: 'unlink' })).toBe(true)
    expect(await controls.applySync(id, link, { kind: 'ack', sent, link })).toBe(false)
    expect(controls.active.value?.sync).toBeUndefined()
  })

  it('切换文档后拉取只更新指定的原文档，不打断新文档输入', async () => {
    const { controls, id, link, sent, content } = await linked()
    expect(await controls.duplicate()).toBe(true)
    const copy = controls.active.value!
    expect(copy.sync).toBeUndefined()
    content.value.code = '正在编辑副本'
    const incoming = createWorkDocument({ ...initial, code: '远端更新' }, '远端改名')
    expect(await controls.applySync(id, link, { kind: 'pull', link, expected: sent, incoming, keepBoth: false })).toBe(true)
    expect(controls.active.value?.id).toBe(copy.id)
    expect(content.value.code).toBe('正在编辑副本')
    expect(controls.findDocument(id)).toMatchObject({ title: '远端改名', code: '远端更新', sync: link })
  })

  it('本机改名待同步，移入回收站并恢复后不再指向远端', async () => {
    const { controls, id, content, data } = await linked()
    expect(await controls.rename(id, '新名称')).toBe(true)
    expect(controls.active.value?.sync?.dirty).toBe(true)
    content.value.code = '删除前的最后一句'
    expect(await controls.removeDocument(id)).toBe(true)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).trash?.[0].sync).toBeUndefined()
    expect(await controls.restoreDocument(id)).toBe(true)
    expect(controls.active.value?.sync).toBeUndefined()
    expect(content.value.code).toBe('删除前的最后一句')
  })

  it.each([false, true])('恢复线索仅存在本地，移动到回收站或清空（%s）都不会自动同步', async all => {
    const { controls, id, link, data, sent } = await linked()
    expect(await (all ? controls.clearDocuments() : controls.removeDocument(id))).toBe(true)
    const stored = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(stored.trash![0].restoreHint).toEqual(link)
    expect(stored.trash![0].sync).toBeUndefined()
    const { serializeLibraryFile } = await import('../utils/libraryFile')
    expect(serializeLibraryFile(stored, true)).not.toContain(link.account)
    expect(await controls.restoreDocument(id)).toBe(true)
    const hint = parseLibrary(data.get(LIBRARY_KEY)!).documents.find(d => d.id === id)!.restoreHint!
    expect(hint).toEqual(link)
    expect(serializeWorkDocument(controls.active.value!)).toBe(sent)
    const choice = { local: sent, link, remote: createWorkDocument(initial, controls.active.value!.title),
      signal: new AbortController().signal }
    expect(await controls.resolveRestored(id, hint, { ...choice, link: { ...link, account: '2'.repeat(64) } })).toBe(false)
    expect(await controls.resolveRestored(id, hint, { ...choice, signal: AbortSignal.abort() })).toBe(false)
    expect(await controls.resolveRestored(id, hint, choice)).toBe(true)
    expect(controls.active.value?.sync).toEqual(link)
    expect(controls.active.value?.restoreHint).toBeUndefined()
    expect(await controls.resolveRestored(id, hint, choice)).toBe(false)
  })

  it('核对时本地改动或关联到其他文件，不会被晚到的原文件核对覆盖', async () => {
    const { controls, content, id, link, sent } = await linked()
    await controls.removeDocument(id)
    await controls.restoreDocument(id)
    const choice = { local: sent, link, remote: createWorkDocument(initial), signal: new AbortController().signal }
    content.value.code = '继续编辑'
    expect(await controls.resolveRestored(id, link, choice)).toBe(false)
    expect(controls.active.value?.restoreHint).toEqual(link)
    expect(await controls.applySync(id, undefined, { kind: 'ack', link: { ...link, name: '另一份.md' }, sent })).toBe(true)
    expect(controls.active.value?.restoreHint).toBeUndefined()
    expect(await controls.resolveRestored(id, link)).toBe(false)
    expect(controls.active.value?.code).toBe('继续编辑')
  })

  it('保留两份时超过 50 份也能生成独立副本，空间确实不足时保留原状', async () => {
    const { controls, id, link, sent, data } = await linked()
    for (let i = 1; i < 50; i++) expect(await controls.duplicate(id)).toBe(true)
    await controls.selectDocument(id)
    const before = data.get(LIBRARY_KEY)
    const incoming = createWorkDocument({ ...initial, code: '远端稿' })
    const both = () => controls.applySync(id, link, { kind: 'pull', link, expected: sent, incoming, keepBoth: true })
    const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
    expect(await both()).toBe(false)
    write.mockRestore()
    expect(data.get(LIBRARY_KEY)).toBe(before)
    expect(controls.active.value?.code).toBe(initial.code)
    expect(incoming.code).toBe('远端稿')
    expect(await both()).toBe(true)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents).toHaveLength(51)
    expect(controls.findDocument(id)?.code).toBe('远端稿')
    expect(controls.active.value?.sync).toBeUndefined()
    expect(controls.active.value?.code).toBe(initial.code)
  })

  it('收到其他标签页的写入后，迟到的拉取不能覆盖内存或磁盘', async () => {
    const { controls, id, link, sent, content, data, events } = await linked()
    const before = data.get(LIBRARY_KEY)
    events.storage({ key: LIBRARY_KEY, newValue: '其他窗口已写入' })
    const incoming = createWorkDocument({ ...initial, code: '新的远端' })
    expect(await controls.applySync(id, link, { kind: 'pull', link, expected: sent, incoming, keepBoth: false })).toBe(false)
    expect(data.get(LIBRARY_KEY)).toBe(before)
    expect(content.value.code).toBe(initial.code)
    expect(controls.status.value).toMatch(/其他标签页/)
  })
})

describe('文档状态切换（Vue 生命周期与响应式集成，不启动浏览器）', () => {
  it('多份文档改名、删除和恢复后，快照可复制，保存能完整恢复上一版', async () => {
    const documents = Array.from({ length: 120 }, (_, i) => createWorkDocument(initial, '项目 ' + i))
    const { id } = documents[0]
    const activeId = documents[119].id
    const trash = [createWorkDocument(initial, '旧文档')]
    const { controls, content, data } = await setup(JSON.stringify({ version: 1, documents, activeId, trash }))
    const snapshot = () => structuredClone(toRaw(controls.library.value))
    expect(await controls.rename(id, '差旅报销')).toBe(true)
    expect(snapshot().documents[0].title).toBe('差旅报销')
    expect(await controls.removeDocument(id)).toBe(true)
    expect(snapshot().trash).toHaveLength(2)
    expect(await controls.restoreDocument(id)).toBe(true)
    expect(await controls.selectDocument(activeId)).toBe(true)
    const before = data.get(LIBRARY_KEY)!
    const previous = parseLibrary(before)
    expect(snapshot()).toEqual(previous)
    expect(previous.trash).toEqual(trash)
    expect(previous.documents).toHaveLength(documents.length)
    expect(previous.documents.find(d => d.id === id)?.title).toBe('差旅报销')
    content.value.code = 'flowchart TD\nA[申请] --> B[审批]'
    expect(await controls.saveNow()).toBe(true)
    const current = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(current).toEqual(snapshot())
    expect(current.activeId).toBe(activeId)
    expect(current.documents.find(d => d.id === activeId)?.code).toBe(content.value.code)
    expect(current.documents.filter(d => d.id !== activeId)).toEqual(previous.documents.filter(d => d.id !== activeId))
    expect(data.get(BACKUP_KEY)).toBe(before)
  })

  it('助手方案另存为新文档会保留尚未自动保存的原稿和排版，并分配唯一名称', async () => {
    const { controls, content, data } = await setup()
    content.value.code = '临时编辑'
    content.value.settings.pngPadding = 16
    await nextTick()
    expect(controls.createFromDiagram('   ')).toBe(false)
    expect(controls.createFromDiagram('graph TD\nA --> B')).toBe(true)
    await nextTick()
    expect(controls.createFromDiagram('mindmap\n  开发')).toBe(true)
    await nextTick()
    expect(controls.createFromDiagram('graph TD\nB --> C')).toBe(true)
    await nextTick()
    expect(controls.createFromDiagram('mindmap\n  开发\n    测试')).toBe(true)
    const stored = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(stored.documents.map(d => d.code)).toEqual(['临时编辑', 'graph TD\nA --> B', 'mindmap\n  开发', 'graph TD\nB --> C', 'mindmap\n  开发\n    测试'])
    expect(stored.documents.slice(1).map(d => d.title)).toEqual(['AI 图表', '开发', 'AI 图表 2', '开发 2'])
    expect(stored.documents.every(d => d.settings.pngPadding === 16)).toBe(true)
  })
  it('迁移旧草稿后自动保存源码与排版参数', async () => {
    const { content, data, saved } = await setup()
    content.value.code = '修改后的源码'
    content.value.settings.nodeSizing.width = 280
    await nextTick()
    expect(saved.value).toBe(false)
    vi.advanceTimersByTime(600)
    const stored = parseLibrary(data.get(LIBRARY_KEY)!).documents[0]
    expect(stored.code).toBe('修改后的源码')
    expect(stored.settings.nodeSizing.width).toBe(280)
    expect(saved.value).toBe(true)
  })
  it('启动恢复完整文档，切换前保存尚未落盘的编辑，不串文档', async () => {
    const first = createWorkDocument(initial, '第一份')
    const second = createWorkDocument(
      { ...initial, code: '第二份源码', settings: { ...initial.settings, theme: 'dark' } },
      '第二份',
    )
    const { content, root, data, loaded } = await setup(
      JSON.stringify({ version: 1, activeId: first.id, documents: [first, second] }),
    )
    content.value.code = '第一份最新源码'
    await nextTick()
    find(root, (node) => node.type === 'select')!.props.onChange({ target: { value: second.id } })
    await nextTick()
    vi.advanceTimersByTime(600)
    const library = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(library.documents[0].code).toBe('第一份最新源码')
    expect(library.documents[1].code).toBe('第二份源码')
    expect(content.value.settings.theme).toBe('dark')
    expect(loaded.value).toBe(second.id)
  })
  it('接收其他标签页的修改后不覆盖远端新状态', async () => {
    const { content, data, events, saved } = await setup()
    vi.advanceTimersByTime(600)
    const remote = data.get(LIBRARY_KEY)!
    content.value.code = '尚未保存的本地编辑'
    await nextTick()
    events.storage({ key: LIBRARY_KEY, newValue: '其他标签页内容' })
    vi.advanceTimersByTime(1000)
    expect(data.get(LIBRARY_KEY)).toBe(remote)
    expect(saved.value).toBe(false)
  })
  it.each(['restore', 'new', 'import', 'remote'])('清空后重新进入，%s 取代自动补位的空画布', async action => {
    const first = await setup()
    const original = first.loaded.value
    expect(await first.controls.clearDocuments()).toBe(true)
    expect(first.controls.listedLibrary.value.documents).toHaveLength(0)
    const local = first.data.get(LIBRARY_KEY)
    cleanup()
    const { controls: c, loaded, data } = await setup(local)
    expect(c.listedLibrary.value.documents).toHaveLength(0)
    const blank = loaded.value
    const remote = createWorkDocument(initial, '审核')
    if (action === 'restore') expect(await c.restoreDocument(original)).toBe(true)
    if (action === 'new') expect(await c.newDocument('保留空白', 'blank')).toBe(true)
    if (action === 'import') expect(await c.importDocument({ target: {
      files: [new File(['flowchart TD\nA --> B'], '审批.mmd')], value: '',
    } } as unknown as Event)).toBe(true)
    if (action === 'remote') expect(await c.importRemote(remote)).toBe(true)
    expect(loaded.value).not.toBe(blank)
    expect(c.listedLibrary.value.documents).toHaveLength(1)
    const stored = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(stored.documents.map(d => d.id)).toEqual([loaded.value])
    expect(stored.trash?.map(d => d.id)).toEqual(action === 'restore' ? [] : [original])
  })

  it.each(['edit', 'rename', 'save', 'settings', 'legacy'])('%s 后的空白文档与恢复的原文并存', async action => {
    const saved = createWorkDocument(initial, '原稿')
    const blank = createWorkDocument({ ...initial, code: '' })
    const { content, controls: c, loaded } = action === 'legacy'
      ? await setup(JSON.stringify({ version: 1, activeId: blank.id, documents: [blank], trash: [saved] }))
      : await setup()
    if (action !== 'legacy') expect(await c.removeCurrent()).toBe(true)
    const id = loaded.value
    const original = c.library.value.trash![0].id
    if (action === 'rename') expect(await c.rename(id, '未命名文档')).toBe(true)
    if (action === 'edit') {
      content.value.code = '我的草稿'
      await nextTick()
      content.value.code = ''
    }
    if (action === 'settings') content.value.settings.pngPadding = 64
    if (action === 'save') expect(await c.saveNow()).toBe(true)
    await nextTick()
    expect(c.listedLibrary.value.documents).toHaveLength(1)
    expect(await c.restoreDocument(original)).toBe(true)
    expect(c.listedLibrary.value.documents.map(doc => doc.id)).toEqual([id, original])
  })

  it('删除最后一份文档时保留可编辑入口，恢复包含未保存编辑的完整副本', async () => {
    const { content, data, controls } = await setup()
    content.value.code = '删除前刚输入的源码'
    content.value.settings.nodeSizing.width = 350
    await nextTick()
    controls.removeCurrent()
    await nextTick()
    vi.advanceTimersByTime(600)
    const deleted = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(deleted.documents).toHaveLength(1)
    expect(deleted.documents[0].code).toBe('')
    expect(deleted.trash?.[0].code).toBe('删除前刚输入的源码')
    controls.restoreDocument(deleted.trash![0].id)
    await nextTick()
    vi.advanceTimersByTime(600)
    expect(content.value.code).toBe('删除前刚输入的源码')
    expect(content.value.settings.nodeSizing.width).toBe(350)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).trash).toEqual([])
  })
  it('清空全部文档时只写入一次主库，保留回收站和待保存的源码及设置', async () => {
    const documents = [createWorkDocument(initial, '同名'), createWorkDocument(initial, '同名')]
    const trash = Array.from({ length: 103 }, () => createWorkDocument(initial))
    const original = JSON.stringify({ version: 1, activeId: documents[1].id, documents, trash })
    const { controls, data, content, loaded } = await setup(original)
    const writes = vi.spyOn(localStorage, 'setItem')
    content.value.code = '刚刚输入'
    content.value.settings.pngPadding = 16
    await nextTick()
    expect(controls.clearDocuments()).toBe(true)
    await nextTick()
    vi.advanceTimersByTime(1000)
    const stored = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(writes.mock.calls.filter(([key]) => key === LIBRARY_KEY)).toHaveLength(1)
    expect(stored.trash).toEqual([...trash, documents[0], { ...documents[1], code: '刚刚输入',
      settings: { ...initial.settings, pngPadding: 16 }, updatedAt: expect.any(String) }])
    expect(stored.documents).toHaveLength(1)
    expect(stored.documents[0]).toMatchObject({ id: loaded.value, code: '', title: '未命名文档' })
    expect(content.value.code).toBe('')
    expect(data.get(BACKUP_KEY)).toBe(original)
    expect(controls.restoreDocument(documents[1].id)).toBe(true)
    expect(content.value.code).toBe('刚刚输入')
    expect(content.value.settings.pngPadding).toBe(16)
  })
  it('浏览器配额不足时不分批清空，不覆盖现有记录', async () => {
    const documents = [createWorkDocument(initial), createWorkDocument(initial)]
    const trash = Array.from({ length: 73 }, () => createWorkDocument(initial))
    const original = JSON.stringify({ version: 1, activeId: documents[0].id, documents, trash })
    const { controls, data, loaded } = await setup(original)
    localStorage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
    expect(controls.clearDocuments()).toBe(false)
    expect(controls.status.value).toContain('空间不足')
    expect(loaded.value).toBe(documents[0].id)
    expect(controls.library.value).toEqual(JSON.parse(original))
    expect(data.get(LIBRARY_KEY)).toBe(original)
    expect(data.has(BACKUP_KEY)).toBe(false)
  })
  it('清空回收站只移除回收站中的文档', async () => {
    const { controls, data } = await setup()
    controls.duplicate()
    await nextTick()
    controls.removeCurrent()
    await nextTick()
    const activeId = controls.library.value.activeId
    controls.emptyTrash()
    const stored = parseLibrary(data.get(LIBRARY_KEY)!)
    expect(stored.activeId).toBe(activeId)
    expect(stored.documents).toHaveLength(1)
    expect(stored.trash).toEqual([])
    expect(parseLibrary(data.get(BACKUP_KEY)!).trash).toEqual([])
  })
})

it('随机文档操作与按 ID 保存的源码模型一致', async () => {
  const step = fc.tuple(fc.integer({ min: 0, max: 9 }), fc.nat(), fc.string())
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 12, maxLength: 35 }), async (steps) => {
      const { controls: c, content, data, loaded } = await setup()
      const live = new Map([[loaded.value, initial.code]])
      // The storage layer always has a writable slot. Only a slot created
      // after the last deletion can disappear when a document is opened.
      let slot: string | undefined
      const trash = new Map<string, string>()
      const purged = new Set<string>()
      try {
        for (const [op, n, text] of steps) {
          const id = [...live.keys()][n % live.size]
          const deleted = [...trash.keys()][n % trash.size]
          switch (op) {
            case 0:
              c.newDocument('新' + text, 'blank')
              live.set(loaded.value, '')
              break
            case 1:
              c.selectDocument(id)
              expect(loaded.value).toBe(id)
              break
            case 2:
              content.value.code = text
              live.set(loaded.value, text)
              break
            case 3:
              c.duplicate(id)
              live.set(loaded.value, live.get(id)!)
              break
            case 4: {
              c.rename(id, '改' + text + '📝'.repeat(45))
              const docs = c.library.value.documents
              expect(searchDocuments(docs, '改', 'title', false).some((item) => item.id === id)).toBe(true)
              expect(encodeURIComponent(docs.find((item) => item.id === id)!.title)).toBeTruthy()
              break
            }
            case 5:
              if (slot) {
                expect(c.removeDocument(id)).toBe(false)
                break
              }
              c.removeDocument(id)
              trash.set(id, live.get(id)!)
              live.delete(id)
              if (!live.size) {
                slot = loaded.value
                live.set(slot, '')
              }
              break
            case 6:
              if (deleted) {
                c.restoreDocument(deleted)
                live.set(deleted, trash.get(deleted)!)
                trash.delete(deleted)
              }
              break
            case 7:
              if (deleted) purged.add(deleted)
              c.emptyTrash(deleted ?? '')
              trash.delete(deleted)
              break
            case 8:
              for (const id of trash.keys()) purged.add(id)
              c.emptyTrash()
              trash.clear()
              break
            case 9:
              if (slot) {
                expect(c.clearDocuments()).toBe(false)
                break
              }
              expect(c.clearDocuments()).toBe(true)
              for (const [id, code] of live) trash.set(id, code)
              live.clear()
              slot = loaded.value
              live.set(slot, '')
              break
          }
          if (slot && (op === 0 || op === 3 || (op === 6 && deleted))) {
            live.delete(slot)
            slot = undefined
          }
          if (op === 4 || (op === 2 && text)) slot = undefined
          await nextTick()
          vi.advanceTimersByTime(600)
          const stored = parseLibrary(data.get(LIBRARY_KEY)!)
          if (purged.size) {
            const backup = parseLibrary(data.get(BACKUP_KEY)!)
            for (const item of [...backup.documents, ...backup.trash!])
              expect(purged.has(item.id)).toBe(false)
          }
          expect(stored.activeId).toBe(loaded.value)
          expect(stored.emptyCanvas).toBe(slot)
          expect(c.listedLibrary.value.documents.map(d => d.id)).toEqual([...live.keys()].filter(id => id !== slot))
          expect(live.get(loaded.value)).toBe(content.value.code)
          expect(stored.documents.map((d) => [d.id, d.code])).toEqual([...live])
          expect(stored.trash!.map((d) => [d.id, d.code])).toEqual([...trash])
        }
      } finally {
        cleanup()
        cleanup = () => {}
      }
    }),
    { numRuns: 55 },
  )
})

it('本地写入失败不切走草稿，不假装完成重命名、删除或清空', async () => {
  const { controls: c, data, content, loaded, saved } = await setup()
  const first = loaded.value
  c.duplicate()
  await nextTick()
  c.duplicate()
  await nextTick()
  c.removeDocument(first)
  const before = data.get(LIBRARY_KEY)
  const id = loaded.value
  const title = c.active.value!.title
  content.value.code = '还没保存'
  await nextTick()
  localStorage.setItem = () => {
    throw new Error('quota')
  }
  expect(c.emptyTrash('')).toBe(false)
  for (const result of [
    c.newDocument(),
    c.createFromDiagram('graph TD\nA-->B'),
    c.selectDocument(c.library.value.documents[0].id),
    c.removeDocument(id),
    c.clearDocuments(),
    c.restoreDocument(first),
    c.rename(id, '改名'),
    c.emptyTrash(),
  ])
    expect(result).toBe(false)
  expect(saved.value).toBe(false)
  expect(loaded.value).toBe(id)
  expect(c.active.value).toMatchObject({ id, title, code: '还没保存' })
  expect(c.library.value.trash![0].id).toBe(first)
  expect(data.get(LIBRARY_KEY)).toBe(before)
})

it('两边都超过 50 份时可以复制、恢复、删除、新建，不丢弃最早记录', async () => {
  const docs = () => Array.from({ length: 93 }, () => createWorkDocument(initial))
  const documents = docs(),
    trash = docs()
  const { controls: c } = await setup(
    JSON.stringify({ version: 1, documents, trash, activeId: documents[0].id }),
  )
  expect(c.duplicate()).toBe(true)
  expect(c.removeCurrent()).toBe(true)
  expect(c.newDocument()).toBe(true)
  expect(c.library.value.trash![0]).toEqual(trash[0])
  expect(c.library.value.documents[0]).toEqual(documents[0])
  expect(c.emptyTrash('')).toBe(false)
  expect(c.emptyTrash(trash[1].id)).toBe(true)
  expect(c.removeCurrent()).toBe(true)
  await nextTick()
  expect(c.restoreDocument(trash[0].id)).toBe(true)
  expect(c.active.value!.id).toBe(trash[0].id)
})

it('主记录为空、缺失或损坏时找回备份，永久删除后再从备份启动也不能恢复已删除项', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(undefined, '', 'null', '{bad'),
      fc.nat(),
      fc.boolean(),
      fc.integer({ min: 1, max: 8 }),
      async (primary, k, all, n) => {
        const current = createWorkDocument(initial, '保留')
        const trash = Array.from({ length: n }, (_, i) =>
          createWorkDocument({ ...initial, code: '回收' + i }),
        )
        const snapshot = JSON.stringify({ version: 1, activeId: current.id, documents: [current], trash })
        const expected = all ? [] : trash.filter((_, i) => i !== k % n)
        try {
          const { controls: c, data, loaded, saved } = await setup(primary, snapshot)
          expect(loaded.value).toBe(current.id)
          expect(saved.value).toBe(false)
          expect(c.status.value).toContain('已从上一次有效备份恢复')
          expect(data.get(BACKUP_KEY)).toBe(snapshot)
          expect(c.emptyTrash(all ? undefined : trash[k % n].id)).toBe(true)
          expect(saved.value).toBe(true)
          for (const key of [LIBRARY_KEY, BACKUP_KEY]) {
            const library = parseLibrary(data.get(key)!)
            expect(library.documents).toEqual([current])
            expect(library.trash).toEqual(expected)
          }
          cleanup()
          const restored = await setup('{corrupt', data.get(BACKUP_KEY))
          expect(restored.controls.library.value.trash).toEqual(expected)
          expect(restored.loaded.value).toBe(current.id)
        } finally {
          cleanup()
          cleanup = () => {}
        }
      },
    ),
    { numRuns: 30 },
  )
})

it('主库和备份均无效时保存和卸载都不能改写原文', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('', '{bad', 'null', '{"version":99}'),
      fc.string(),
      async (primary, extra) => {
        const broken = '?' + extra
        try {
          const { controls: c, data, content, events, saved } = await setup(primary, broken)
          content.value.code = '本地临时修改'
          await nextTick()
          expect(c.duplicate()).toBe(false)
          events.pagehide({})
          expect(saved.value).toBe(false)
          expect(c.status.value).toContain('原始存储未覆盖')
          expect(data.get(LIBRARY_KEY)).toBe(primary)
          expect(data.get(BACKUP_KEY)).toBe(broken)
        } finally {
          cleanup()
          cleanup = () => {}
        }
      },
    ),
    { numRuns: 20 },
  )
})

it('关闭页面与页面隐藏不能绕过另一个标签持有的锁', async () => {
  const doc = createWorkDocument(initial)
  const original = JSON.stringify({ version: 1, activeId: doc.id, documents: [doc] })
  const request = vi.fn(async (_: string, _options: unknown, run: (lock: null) => unknown) => run(null))
  const { content, data, events, controls } = await setup(original, undefined, { request })
  content.value.code = 'flowchart LR\nlocal --> dirty'
  await nextTick()
  const preventDefault = vi.fn()
  events.beforeunload({ preventDefault })
  events.pagehide({})
  expect(preventDefault).toHaveBeenCalled()
  await vi.runAllTimersAsync()
  expect(request).toHaveBeenCalled()
  expect(controls.status.value).toContain('其他标签页')
  expect(data.get(LIBRARY_KEY)).toBe(original)
  expect(data.has(BACKUP_KEY)).toBe(false)
})

it('浏览器拒绝存储权限时可以临时迁移和编辑，禁止假报保存成功并在离开时提示', async () => {
  const { controls: c, data, content, saved, events } = await setup(undefined, undefined, undefined, true)
  const doc = createWorkDocument(initial, '临时文档')
  const incoming = { version: 1 as const, activeId: doc.id, documents: [doc] }
  expect(c.temporary.value).toBe(true)
  expect(c.importAll({ library: incoming, exportedAt: doc.updatedAt }, 'replace')).toBe(true)
  content.value.code = '本页编辑'
  await nextTick()
  expect(c.duplicate()).toBe(true)
  expect(c.library.value.documents.map(item => item.code)).toEqual(['本页编辑', '本页编辑'])
  const preventDefault = vi.fn()
  events.beforeunload({ preventDefault })
  expect(preventDefault).toHaveBeenCalled()
  expect(saved.value).toBe(false)
  expect(data.size).toBe(0)
  expect(c.status.value).toContain('文档只在本页保留')
})

it('导入无效或超限文件不会改变保存状态，文件选择器允许再次选择同一个文件', async () => {
  const { controls: c, data, saved } = await setup()
  const before = data.get(LIBRARY_KEY)
  for (const file of [
    new File(['{'], '损坏.json'), new File([new Uint8Array([255])], '编码.json'),
    { size: 64 * 1024 * 1024 + 1 },
  ]) {
    const target = { files: [file], value: 'input' }
    const result = await c.importDocument({ target } as unknown as Event, true)
    expect(result).toMatchObject({ error: expect.stringMatching(/JSON|64 MiB/) })
    expect(target.value).toBe('')
    expect(c.importing.value).toBe(false)
    expect(c.status.value).toBe('已保存')
    expect(saved.value).toBe(true)
    expect(data.get(LIBRARY_KEY)).toBe(before)
  }
})

it('合并重复文档中的演练记录后切换并保存，编辑器和库始终指向同一份源码', async () => {
  const { controls, content, data, loaded } = await setup()
  const first = loaded.value
  const form = createWorkDocument({ ...initial, code: 'flowchart TD\nA[报销] --> B[核对]' }, '报销')
  const file = { exportedAt: form.updatedAt, library: { version: 1 as const, activeId: form.id, documents: [form] } }
  expect(await controls.importAll(file, 'merge')).toBe(true)
  form.scenarios = [{ id: 's', diagram: 0, name: '核对后拨款', start: 'A', path: ['A-B'] }]
  expect(await controls.importAll(file, 'merge')).toBe(true)
  const id = controls.library.value.documents[1].id
  expect(await controls.selectDocument(id)).toBe(true)
  expect(loaded.value).toBe(id)
  expect(content.value.code).toBe(form.code)
  content.value.settings.nodeSizing.fontSize = 18
  expect(controls.active.value!.settings.nodeSizing.fontSize).not.toBe(18)
  expect(await controls.saveNow()).toBe(true)
  expect(await controls.selectDocument(first)).toBe(true)
  expect(await controls.selectDocument(id)).toBe(true)
  const saved = parseLibrary(data.get(LIBRARY_KEY)!)
  expect(saved.documents.map(doc => doc.code)).toEqual([initial.code, form.code])
  expect(saved.documents[1].scenarios?.[0].name).toBe('核对后拨款')
  expect(content.value.settings.nodeSizing.fontSize).toBe(18)
})

it('文档库导入只提交一次，替换当前编辑器时若空间不足则完整保留原库', async () => {
  const { controls: c, data, content, loaded } = await setup()
  content.value.code = '手动编辑'
  await nextTick()
  const a = createWorkDocument(initial, 'A')
  const b = createWorkDocument({ ...initial, code: '新内容' }, 'B')
  const file = { exportedAt: new Date().toISOString(), library: { version: 1 as const, documents: [a, b], activeId: b.id } }
  expect(c.importAll(file, 'merge')).toBe(true)
  const merged = data.get(LIBRARY_KEY)!
  expect(content.value.code).toBe('手动编辑')
  expect(parseLibrary(merged).documents).toHaveLength(3)
  const original = localStorage.setItem
  localStorage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  expect(c.importAll(file, 'replace')).toBe(false)
  expect(data.get(LIBRARY_KEY)).toBe(merged)
  expect(c.library.value.documents).toHaveLength(3)
  expect(content.value.code).toBe('手动编辑')
  localStorage.setItem = original
  expect(c.importAll(file, 'replace')).toBe(true)
  expect(data.get(BACKUP_KEY)).toBe(merged)
  expect(c.library.value.documents).toHaveLength(2)
  expect(loaded.value).toBe(c.library.value.documents[1].id)
  expect(content.value.code).toBe('新内容')
})

it('预览导入之后另一标签页先写入时，不覆盖其他标签页的数据', async () => {
  const { controls: c, data } = await setup()
  const remote = createWorkDocument(initial, '来自另一页')
  const other = { version: 1 as const, documents: [remote], activeId: remote.id }
  data.set(LIBRARY_KEY, JSON.stringify(other))
  expect(c.importAll({ library: other, exportedAt: remote.updatedAt }, 'replace')).toBe(false)
  expect(c.status.value).toContain('其他标签页')
  expect(c.active.value?.title).not.toBe(remote.title)
  expect(parseLibrary(data.get(LIBRARY_KEY)!).activeId).toBe(remote.id)
})

it.each(['replace', 'clear', 'empty', 'remove', 'purge', 'merge'])('确认后锁内收到其他页写入，保护文档和回收站 · %s', async mode => {
  const a = createWorkDocument(initial, '当前')
  const b = createWorkDocument(initial, '旧流程')
  const deleted = createWorkDocument(initial, '已删除')
  const original = { version: 1 as const, activeId: a.id, documents: [a, b], trash: [deleted] }
  const request = vi.fn(async (_: string, _options: unknown, run: (lock: object) => unknown) => run({}))
  const { controls, data } = await setup(JSON.stringify(original), undefined, { request })
  const imported = createWorkDocument(initial, '新文件')
  const file = { exportedAt: a.updatedAt, library: { version: 1 as const, documents: [imported], activeId: imported.id } }
  const apply = () => {
    switch (mode) {
      case 'clear': return controls.clearDocuments()
      case 'empty': return controls.emptyTrash()
      case 'purge': return controls.emptyTrash(deleted.id)
      case 'remove': return controls.removeDocument(b.id)
      default: return controls.importAll(file, mode === 'merge' ? 'merge' : 'replace')
    }
  }
  const writing = apply()
  // Simulate a peer replacing and renaming non-active files without changing
  // either count. The storage event hasn't reached the waiting tab yet.
  const newer = JSON.stringify({ ...original, documents: [a, { ...b, title: '刚审核' }], trash: [{ ...deleted, title: '刚退回' }] })
  data.set(LIBRARY_KEY, newer)
  if (mode === 'merge') {
    expect(await writing).toBe(true)
    expect(parseLibrary(data.get(LIBRARY_KEY)!).documents.map(doc => doc.title)).toEqual(['当前', '刚审核', '新文件'])
    return
  }
  expect(await writing).toBe(false)
  expect(controls.status.value).toContain('文档库已更新')
  expect(data.get(LIBRARY_KEY)).toBe(newer)
  expect(controls.library.value.trash?.[0].title).toBe('刚退回')
  expect(await apply()).toBe(true)
})
