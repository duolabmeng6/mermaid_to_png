import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { flowchartStructure } from './editFlowchartNode'
import { createRun, traceRun } from './flowRun'
import { plainDiagram } from './plainDiagram'
import { readFlowTable, tableFlow } from './tableFlow'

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
