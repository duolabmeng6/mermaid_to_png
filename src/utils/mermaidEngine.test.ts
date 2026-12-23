import { expect, it } from 'vitest'
import { drawSvg } from './mermaidEngine'

// Changing one diagram's directives or temporarily rendering a different
// document must never change the next image with the original site config.
it('复用引擎时主题、错误和源码指令不串到下一张图', async () => {
  const source = 'flowchart LR\n A[申请] --> B[审批]'
  const config = { layout: 'studio-layered', theme: 'default' as const, startOnLoad: false }
  const draw = (text = source) => drawSvg('repeat', text, { ...config })
  const first = await draw()
  expect(await draw('---\nconfig:\n  theme: dark\n---\n' + source)).not.toBe(first)
  expect(await draw()).toBe(first)
  await expect(draw('flowchart LR\n A[')).rejects.toThrow()
  expect(await draw()).toBe(first)
  expect(await drawSvg('repeat', source, { ...config, flowchart: { rankSpacing: 190 } })).not.toBe(first)
  expect(await draw()).toBe(first)
})
