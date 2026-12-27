import { expect, it } from 'vitest'
import { searchHelp } from './helpSearch'

const guides: [string, string | string[], string?][] = [
  ['换电脑后怎么继续？', '保留子流程关联和情景，导出全部文档'],
  ['如何进入子流程再返回？', ['点击节点，关联文档。', '返回上级。']],
  ['如何导出 Word 或 PPT？', '选择分享与交付 · PowerPoint，导出幻灯片。'],
  ['如何演练？', '报销回放', '提交 → 重新提交'],
]

it('优先标题和完整词组，输入问句也可以找到对应操作', () => {
  for (const phrase of ['子流程', '怎么做子流程', '请问，怎么新建一个子流程？', '如何建子流程啊']) {
    expect(searchHelp(guides, phrase).items[0]).toBe(guides[1])
  }
  for (const phrase of ['导出PPT', '如何导出ＰＰＴ？', '做成pptx', '导出 powerPoint', '导出幻灯片']) {
    expect(searchHelp(guides, phrase).items[0]).toBe(guides[2])
  }
  expect(searchHelp(guides,'换电脑 子流程').items).toEqual([guides[0]])
  expect(searchHelp(guides,'报销 重新提交').items).toEqual([guides[3]])
  expect(searchHelp(guides,'随便编的内容').items).toHaveLength(0)
  expect(searchHelp(guides,'　').items).toEqual(guides)
})

it('无完整命中时给出相关功能，完整匹配不插入不相关的条目', () => {
  expect(searchHelp(guides,'我想让同事帮我修改PPT').related).toEqual(['ppt'])
  expect(searchHelp(guides,'子流程').related).toEqual([])
  expect(searchHelp(guides,'子流程').items).toEqual([guides[1], guides[0]])
})
