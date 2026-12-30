import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { flowchartStructure } from './editFlowchartNode'
import { createRun, traceRun } from './flowRun'
import { plainDiagram } from './plainDiagram'
import { tableSop } from './tableSop'
import { columnWarning, readFlowTable, tableFlow, type FlowColumns } from './tableFlow'

it.each(['\t', ',', '，', ';', '|'])('保留表头映射、条件、返回路径、结束行和相同条件去重 %j', sep => {
  const text = '\ufeff当前步骤,条件,下一步\r\n申请,,审批\r\n审批,通过,打款\r\n审批,驳回,补充\r\n补充,重新提交,审批\r\n打款,,\r\n审批,通过,打款'.replaceAll(',', sep)
  const result = tableFlow(readFlowTable(text))
  expect(result).toMatchObject({ nodes: 4, edges: 4, duplicates: 1 })
  const graph = flowchartStructure(result.code)
  expect(graph.partial).toBe(false)
  expect(graph.decisions).toEqual(new Set(['N2']))
  expect(graph.edges.map(edge => edge.label)).toEqual(['', '通过', '驳回', '重新提交'])
  expect(traceRun(createRun(graph), 'N1', [0, 2, 3, 1])).toEqual(['N1', 'N2', 'N4', 'N2', 'N3'])
  expect(plainDiagram(text)).toMatchObject({ id: 'plain-table', code: result.code })
})
it('带引号 CSV、跨行、公式与 Markdown 仅作文字，不执行或拼入源码', () => {
  const csv = 'from,to,label\n"领,取","换\n行","他说""好"""\n"=SUM(1,2)","a""] --> EXTRA",普通'
  const graph = flowchartStructure(tableFlow(readFlowTable(csv)).code)
  expect([...graph.labels.values()]).toEqual(['领,取', '换\n行', '=SUM(1,2)', 'a"] --> EXTRA'])
  expect(graph.edges.map(e => e.label)).toEqual(['他说"好"', '普通'])
  const markdown = '| **步骤** |下一步|条件|\n|:--|---:|---|\n|申请|审批|A\\|B|\n|申请|审批|正常|'
  const edges = flowchartStructure(tableFlow(readFlowTable(markdown)).code).edges
  expect(edges.map(e => e.label)).toEqual(['A|B', '正常'])
  expect(plainDiagram('计划\n\t周末\n\t\t买菜')?.id).toBe('plain-mind')
  expect(plainDiagram('flowchart TD\n A[申请]\t-->B')).toBeUndefined()
  expect(plainDiagram('申请\t审批\n审批\t打款')?.id).toBe('plain-table')
})
it('允许任意列顺序，缺少列与重复映射有明确提示', () => {
  const data = readFlowTable('发起人\t接收人\t序号\n张三\t李四\t5')
  expect(tableFlow(data, true, { from: 1, to: 0, condition: -1 }).first).toBe('李四')
  expect(() => tableFlow(data, true, { from: 0, to: 0, condition: -1 })).toThrow(/不同/)
  for (const [value, message] of [
    ['步骤,下一步\n,打款', '第 2 行'], ['步骤,下一步,条件\n申请,,是', '缺少下一步'],
    ['步骤,下一步\n"申请,审批', '双引号'], ['只有一列', '两列'], ['A\tB\n'.repeat(503), '500'],
  ]) expect(() => tableFlow(readFlowTable(value))).toThrow(message)
})
it('随机表格的可演练关系与去重后的输入一致', () => {
  const value = fc.constantFrom('A', '报销', '1', '%%', 'A&B', '未通过', 'a[b]', 'a|"b', '#92;', '🏡', 'x-->y', 'a\x60b', '<b>')
  const quote = (text: string) => '"' + text.replaceAll('"', '""') + '"'
  return fc.assert(fc.property(fc.array(fc.tuple(value, value, value), { minLength: 1, maxLength: 25 }), rows => {
    const text = 'source,target,label\n' + rows.map(row => row.map(quote).join(',')).join('\n')
    const { labels, edges, partial } = flowchartStructure(tableFlow(readFlowTable(text)).code)
    expect(partial).toBe(false)
    expect(edges.map(e => JSON.stringify([labels.get(e.from), labels.get(e.to), e.label]))).toEqual(
      [...new Set(rows.map(row => JSON.stringify(row)))])
  }), { numRuns: 120 })
})

it('五列办公表跳过序号、办理人，自动映射 2、4、5 列，条件和重提保留', () => {
  const rows = '1\t申请报销\t小李\t主管审核\t\n2\t主管审核\t王经理\t财务打款\t同意\n3\t主管审核\t王经理\t补充材料\t退回\n4\t补充材料\t小李\t主管审核\t重提'
  for (const header of ['序号\t环节\t办理人\t后续环节\t审批结果','编号\t当前环节\t姓名\t下一环节\t审批 结果',
    '序号\t流程节点\t负责人\t流向节点\t分支条件']) {
    const text = header + '\n' + rows
    const data = readFlowTable(text)
    expect(data).toMatchObject({ header: true, named: true, suggested: { from: 1, to: 3, condition: 4 } })
    const result = tableFlow(data)
    expect(result).toMatchObject({ nodes: 4, edges: 4 })
    expect(result.code).not.toMatch(/序号|经理|小李|环节/)
    expect(flowchartStructure(result.code).edges.map(e => e.label)).toEqual(['','同意','退回','重提'])
    expect(plainDiagram(text)?.code).toBe(result.code)
  }
})

it('不把序号列、说明页当成关系，允许显式映射、数字节点和按列名的英文表格', () => {
  expect(plainDiagram('1\t申请\n2\t审批\n3\t打款')?.id).not.toBe('plain-table')
  const data = readFlowTable('序号\t流程\t下个动作\n1\t申请\t审批\n2\t审批\t打款')
  expect(columnWarning(data, data.header, data.suggested)).toMatch(/序号/)
  expect(columnWarning(data, true, { from: 1, to: 2, condition: -1 })).toBeFalsy()
  expect(columnWarning(readFlowTable('使用说明，先查看报销审批工作表'))).toMatch(/说明/)
  expect(columnWarning(readFlowTable('步骤\t下一步\n1\t2\n2\t3'))).toBeFalsy()
  expect(readFlowTable('From,Next Step,Outcome\nreview,pay,yes').named).toBe(true)
})

function importSop(text: string, mapping?: FlowColumns) {
  const table = readFlowTable(text)
  const { steps, code } = tableFlow(table, true, mapping)
  return { sop: tableSop(table.rows, mapping ?? table.suggested, steps), code }
}

it('预填 SOP 只合并同名步骤的明确值，区分人员和角色，保留末行和多行单元格', () => {
  const text = '步骤,下一步,条件,责任人,时限,工资\n申请,主管审批,,小魏,当天,18000\n主管审批,结束,通过,直属上级,,\n主管审批,申请,驳回,,1 日,\n结束,,,王工,"当日\n17 时前",'
  const { sop, code } = importSop(text)
  expect(sop?.rows).toEqual([
    { nodeId: 'N1', label: '申请', owner: '小魏', description: '时限：当天' },
    { nodeId: 'N2', label: '主管审批', owner: '直属上级', description: '时限：1 日' },
    { nodeId: 'N3', label: '结束', owner: '王工', description: '时限：当日\n17 时前' },
  ])
  expect(JSON.stringify(sop)).not.toContain('18000')
  expect(code).not.toMatch(/18000|直属上级|当天|小魏|王工|1 日/)
  expect(plainDiagram(text)?.code).toBe(code)
  expect(importSop('步骤,下一步,时限\n财务审核,归档,3 小时').sop?.rows?.[0].owner).toBe('财务')
})

it('SOP 预填跳过已映射列和空列，值冲突或过长时保留生成流程图能力', () => {
  const data = '步骤,负责人,下一步,时限\n甲,小李,乙,上午\n甲,小李,丙,上午'
  expect(importSop(data).sop?.rows).toHaveLength(1)
  expect(importSop(data.replace('小李', '王工')).sop?.error).toContain('第 3 行')
  expect(importSop(data.replace('上午', '下午')).sop?.error).toContain('第 3 行')
  expect(importSop(data.replace('小李', '人'.repeat(81))).sop?.error).toContain('第 2 行')
  expect(importSop(data.replace('上午', '月'.repeat(1998))).sop?.error).toContain('第 2 行')
  expect(importSop(data.replace('时限', '办理人')).sop?.error).toContain('多列')
  expect(importSop('步骤,下一步,负责人\n甲,乙,').sop).toBeUndefined()
  expect(importSop('步骤,下一步,负责人\n甲,乙,小魏', { from: 0, to: 1, condition: 2 }).sop).toBeUndefined()
})
