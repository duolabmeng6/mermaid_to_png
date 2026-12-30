import { computed, ref, shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { diagramCommands, type DraftNode } from './diagramCommands'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'

const original = 'flowchart TD\nA[提交] --> B[审批]'
function session(source = original) {
  const code = ref(source)
  const version = ref(0)
  const draft = shallowRef<DraftNode>()
  const view = computed(() => extractMermaidBlocks(draft.value?.source ?? code.value)[0] ?? null)
  const commit = vi.fn((block, next) => {
    if (next === null || block !== view.value) return false
    code.value = next
    draft.value = undefined
    version.value++
    return true
  })
  const toast = vi.fn()
  const validate = vi.fn(async (_: string) => {})
  const commands = diagramCommands({ view, draft, version, commit, toast, validate,
    locateEdge: vi.fn(), previewLine: vi.fn(), shareView: vi.fn(), setView: vi.fn(),
    cancelInsert: () => { draft.value = undefined } })
  return { code, draft, version, commands, commit, toast, validate }
}

describe('画布指令', () => {
  it.each([original, 'mindmap\n  root((报销))\n    主管审批'])('暂存新节点直到改名，确认只提交一次 · %s', source => {
    const { commands, code, commit, toast, draft } = session(source)
    const parent = source === original ? 'B' : 'node_1'
    const id = commands.insertNode('rectangle', '新节点', parent, 'child', true)!
    expect(draft.value?.id).toBe(id)
    expect(commands.editNodeLabel(parent, '别的节点')).toBe(false)
    expect(commit).not.toHaveBeenCalled()
    expect(code.value).toBe(source)
    expect(commands.editNodeLabel(id, '付款完成')).toBe(true)
    expect(commit).toHaveBeenCalledTimes(1)
    expect(code.value).toContain('付款完成')
    expect(code.value).not.toContain('新节点')
    expect(toast).toHaveBeenCalledWith('已插入节点，可撤销。', 'success', true)
  })

  it('连接时保留虚线回退选项，重复连线不得改变原图', () => {
    const { commands, code, version } = session()
    commands.connectNodes('B', 'A', true)
    const first = code.value
    expect(first).toMatch(/B\s*-\.->\s*A/)
    commands.connectNodes('B', 'A')
    expect(code.value).toBe(first)
    expect(version.value).toBe(1)
  })

  it('相同源码不同版本、正在插入以及渲染失败均不能写回', async () => {
    const { commands, code, version, validate, commit } = session()
    const next = original + ' --> C[归档]'
    const pending = commands.applyFlowEdit(original, next)
    version.value++
    expect(await pending).toBe(false)
    const interrupted = commands.applyFlowEdit(original, next)
    commands.insertNode('rectangle', '新节点', 'B', 'child', true)
    expect(await interrupted).toBe(false)
    commands.cancelInsert()
    validate.mockRejectedValueOnce(new Error())
    expect(await commands.applyFlowEdit(original, next)).toBe(false)
    expect(await commands.applyFlowEdit('过期内容', next)).toBe(false)
    expect(commit).not.toHaveBeenCalled()
    expect(code.value).toBe(original)
    expect(await commands.applyFlowEdit(original, next)).toBe(true)
    expect(code.value).toBe(next)
  })
})
