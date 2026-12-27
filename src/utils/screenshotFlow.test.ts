import { expect, it } from 'vitest'
import { flowchartStructure } from './editFlowchartNode'
import { inspectScreenshotFlow } from './screenshotFlow'

const mistaken = `flowchart TD
    A["报销申请"] --> B{"主管审批"}
    B --> C(["通过"])
    C --> D["财务打款"]
    B --> E(["驳回"])
    E --> F["补充材料"]
    F --> G(["重新提交"])
    G --> A

    classDef box fill:#E6E6FA,stroke:#6C8EE8,stroke-width:2px,color:#333333;
    classDef dec fill:#E6E6FA,stroke:#6C8EE8,stroke-width:2px,color:#333333;
    classDef lbl fill:#FFFFFF,stroke:#9AA4B5,stroke-width:1px,color:#333333,rx:8,ry:8;
    class A,D,F box;
    class B dec;
    class C,E,G lbl;`

it('复现办公截图中条件框被算成步骤的结果，修正为 4 步 4 线且保留类与回路', () => {
  const review = inspectScreenshotFlow(mistaken)!
  expect(review).toMatchObject({ steps: 7, connections: 7, conditions: [] })
  expect(review.options.map(o => o.label)).toEqual(['通过', '驳回', '重新提交'])
  const corrected = review.correct(['C', 'E', 'G'])!
  expect(corrected).toContain('class A,D,F box;')
  expect(corrected).not.toContain('class C,E,G')
  expect(inspectScreenshotFlow(corrected)).toMatchObject({ steps: 4, connections: 4, options: [] })
  expect(flowchartStructure(corrected).edges).toEqual(expect.arrayContaining([
    expect.objectContaining({ from: 'B', to: 'D', label: '通过' }),
    expect.objectContaining({ from: 'B', to: 'F', label: '驳回' }),
    expect.objectContaining({ from: 'F', to: 'A', label: '重新提交' }),
  ]))
})

it('只改选中的词，不覆盖真步骤或已有连线文字', () => {
  const review = inspectScreenshotFlow(mistaken)!
  const corrected = review.correct(['E'])!
  expect(inspectScreenshotFlow(corrected)).toMatchObject({ steps: 6, connections: 6, conditions: ['驳回'] })
  expect(corrected).toMatch(/class C,G lbl;?\n/)
  expect(review.correct(['A'])).toBeNull()
  expect(review.correct([])).toBeNull()
})

it('不猜测判断节点、已有条件、并联、反向、首尾和有歧义的关系', () => {
  for (const body of ['A --> B{通过} --> C','A -->|同意| B[通过] --> C','A --> B[通过] --> C\nB --> D',
    'A & D --> B[通过] --> C','A --> B[通过] --> C\nA --> C', 'A --> B[通过] --> A',
    'A --> B[通过] --> C[驳回] --> D', 'A --> B[通过]', 'A --> B[审批通过后打款] --> C',
    'A --> B[通过] -.-> C', 'A --> B[是] --> C\nA --> E[否] --> C']) {
    expect(inspectScreenshotFlow('flowchart LR\n' + body)?.options ?? [], body).toEqual([])
  }
  expect(inspectScreenshotFlow('sequenceDiagram\nA->>B: 通过')).toBeUndefined()
  expect(inspectScreenshotFlow('flowchart LR\nA[通过] --> B\n???')).toBeUndefined()
})
