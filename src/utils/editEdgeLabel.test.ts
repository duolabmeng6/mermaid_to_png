import { describe, it, expect } from 'vitest'
import { updateEdgeOperator, updateEdgePaint, deleteFlowchartEdge, getFlowchartEdgeLabel, updateFlowchartEdgeLabel } from './editFlowchartNode'
const edge = { fromNodeId: 'A', toNodeId: 'B' }
describe('连接线文字', () => {
  it.each(['-->|旧文字|', '-- 旧文字 -->', '-- old label -->', '-. old label .->', '== old label ==>'])('替换 %s 并保持节点声明', operator => {
    const source = `flowchart LR\n A[起点] ${operator} B[终点]`
    expect(getFlowchartEdgeLabel(source, edge)).not.toBeNull()
    expect(updateFlowchartEdgeLabel(source, edge, '新文字')).toContain('|"新文字"| B[终点]')
  })
  it.each([
    ['--已签名-->', '已签名', '-->'],
    ['-.驳回.->', '驳回', '-.->'],
    ['==复核通过==>', '复核通过', '==>'],
    ['--二审 --->', '二审', '--->'],
    ['-- "A --> B"-->', 'A --> B', '-->'],
  ])('无空格的条件 %s 也可以在图中修改', (wire, label, arrow) => {
    const source = 'flowchart TD\nA' + wire + 'B-->C'
    expect(getFlowchartEdgeLabel(source, edge)).toBe(label)
    expect(updateFlowchartEdgeLabel(source, edge, '补件')).toBe('flowchart TD\nA' + arrow + '|"补件"|B-->C')
  })
  it.each(['--o', '--x', '---', '==>', '-.->', '-->|"A --> B"|'])('完整箭头 %s 不吞掉后续连线', wire => {
    const source = 'flowchart TD\nA' + wire + 'B--驳回-->C'
    expect(getFlowchartEdgeLabel(source, { fromNodeId: 'B', toNodeId: 'C' })).toBe('驳回')
  })
  it('保持箭头类型与长度，不把链中另一段作为标签', () => {
    expect(updateFlowchartEdgeLabel('flowchart LR\n A -- text --> B', edge, '新')).toBe('flowchart LR\n A -->|"新"| B')
    expect(updateFlowchartEdgeLabel('flowchart LR\n A -. text .-> B', edge, '新')).toBe('flowchart LR\n A -.->|"新"| B')
    expect(updateFlowchartEdgeLabel('flowchart LR\n A -->|一| B -->|二| C', {...edge,toNodeId:'C'}, '新')).toBeNull()
  })
  it('添加、清空、平行边与链式边只修改目标', () => {
    const source = 'flowchart LR\r\n A -->|一| B --> C; A -->|二| B %% 保留\r\n'
    const updated = updateFlowchartEdgeLabel(source, {...edge, occurrence:1}, '')
    expect(updated).toBe('flowchart LR\r\n A -->|一| B --> C; A --> B %% 保留\r\n')
    expect(updateFlowchartEdgeLabel('flowchart LR\n A --> B',edge,'文字')).toContain('-->|"文字"|')
  })
  it('特殊字符和换行往返', () => {
    const label = '案例 / 交付 | "引号"\n<测试> & 内容'
    const updated = updateFlowchartEdgeLabel('flowchart LR\n A --> B', edge, label)!
    expect(getFlowchartEdgeLabel(updated,edge)).toBe(label)
  })
  it('忽略注释和节点标签内的伪连线', () => {
    const source = 'flowchart LR\n %% A -->|伪造| B\n X["A --> B"]\n A -->|真实| B'
    expect(getFlowchartEdgeLabel(source,edge)).toBe('真实')
    expect(updateFlowchartEdgeLabel(source,{...edge,occurrence:5},'失败')).toBeNull()
  })
})

it('只覆盖第二条平行线，删除前置边重编号，恢复保留手写规则', () => {
  const source = 'flowchart LR\n S --> A\n A -->|通过| B\n A -->|驳回| B\n B --> A\n B --> E\n linkStyle default stroke:blue\n linkStyle 1,3 stroke:green'
  const second = { ...edge, occurrence: 1, parallelCount: 2 }
  const paint = { color: '#ef4444', width: 3 }
  const next = updateEdgePaint(source, second, paint)!
  expect(next).toContain('linkStyle 2 stroke:#ef4444,stroke-width:3px')
  expect(updateEdgePaint(next, second, null)).toBe(source)
  const removed = deleteFlowchartEdge(next, 'S', 'A')!
  expect(removed).toContain('linkStyle 1 stroke:#ef4444')
  expect(updateEdgePaint(removed, second, null)).toContain('linkStyle 0,2 stroke:green')
  expect(updateEdgePaint(source, edge, paint)).toBeNull()
  expect(updateEdgePaint('flowchart TD\n A & C --> B', edge, paint)).toBeNull()
  expect(updateEdgePaint('flowchart TD\n X e1@--> Y\n A --> B', edge, paint)).toBeNull()
})

it('仅修改当前连接符，保留条件、样式、注释和回边', () => {
  const source = 'flowchart LR\r\n A --> B\r\n A -->|驳回| B %% 原因\r\n B --> A\r\n linkStyle 1 stroke:red'
  const second = { ...edge, occurrence: 1, parallelCount: 2 }
  for (const arrow of ['---','-->','<-->','-.-','-.->','<-.->','===','==>','<==>']) {
    expect(updateEdgeOperator(source, second, arrow)).toBe(source.replace('-->|', arrow + '|'))
  }
  for (const row of ['A ----> B', 'A --o B', 'A & C --> B', 'A --> B --> C']) {
    expect(updateEdgeOperator('flowchart LR\n ' + row, edge, '-->')).toBeNull()
  }
})
