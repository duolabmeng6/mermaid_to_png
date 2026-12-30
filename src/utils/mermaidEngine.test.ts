import { expect, it } from 'vitest'
import { drawSvg } from './mermaidEngine'

// Changing one diagram's directives or temporarily rendering a different
// document must never change the next image with the original site config.
it('复用引擎时主题、错误和源码指令不串到下一张图', async () => {
  const source = 'flowchart LR\n A[申请] --> B[审批]'
  const config = { layout: 'studio-layered', theme: 'default' as const, startOnLoad: false }
  const draw = async (text = source) => (await drawSvg('repeat', text, { ...config })).svg
  const first = await draw()
  expect(first).toContain('<svg')
  expect(await draw('---\nconfig:\n  theme: dark\n---\n' + source)).not.toBe(first)
  expect(await draw()).toBe(first)
  await expect(draw('flowchart LR\n A[')).rejects.toThrow()
  expect(await draw()).toBe(first)
  const spaced = await drawSvg('repeat', source, { ...config, flowchart: { rankSpacing: 190 } })
  expect(spaced.svg).not.toBe(first)
  expect(spaced.ranges).toBeUndefined()
  expect(await draw()).toBe(first)
})
