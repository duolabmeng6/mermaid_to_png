import { expect, it } from 'vitest'
import mermaid from 'mermaid'
import { chineseExamples } from '../data/chineseExamples'

it('中文桑基图与事件建模示例仍能由 Mermaid 13 解析并绘制', async () => {
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
  for (const id of ['cn-38', 'cn-39', 'cn-40', 'cn-56', 'cn-57']) {
    const example = chineseExamples.find(item => item.id === id)!
    const result = await mermaid.render('chinese-' + id, example.code)
    expect(result.svg).toContain('<svg')
    expect(result.warnings.filter(warning => warning.code === 'UNEXPECTED_CHARACTER')).toEqual([])
  }
})

it('桑基图支持中文与表情，仍拒绝控制字符和旧版不接受的实体', async () => {
  const result = await mermaid.render('sankey-chinese', 'sankey-beta\n收入💰,预算,30\n预算,支出,20')
  expect(result.svg).toContain('收入💰')
  await expect(mermaid.parse('sankey-beta\nA,\x01B,3')).rejects.toThrow()
  await expect(mermaid.parse('sankey-beta\nA,#124;,3')).rejects.toThrow()
})
