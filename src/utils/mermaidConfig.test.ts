import { afterEach, expect, it } from 'vitest'
import * as fc from 'fast-check'
import mermaid from 'mermaid'

const themes = fc.constantFrom('base', 'dark', 'forest', 'neutral', 'default', 'redux-dark-color')
const size = fc.integer({ min: 8, max: 160 })
const source = 'flowchart LR\n A[申请] --> B[完成]\n A --> C[退回]'

afterEach(() => mermaid.initialize({ startOnLoad: false }))

it('初始化时快照配置，修改原始对象不会影响后续渲染', async () => {
  await fc.assert(fc.asyncProperty(themes, size, size, async (theme, nodeSpacing, rankSpacing) => {
    const config = { theme, securityLevel: 'strict' as const,
      flowchart: { nodeSpacing, rankSpacing }, themeVariables: { primaryColor: '#123456' } }
    mermaid.initialize(config)
    const first = await mermaid.render('config-test', source)
    config.flowchart.nodeSpacing = -1
    config.flowchart.rankSpacing = -1
    config.themeVariables.primaryColor = '#abcdef'
    const next = await mermaid.render('config-test', source)
    expect(next.svg).toBe(first.svg)
  }), { numRuns: 40 })
})

it('重新初始化生效，源码不能覆盖受保护的安全配置', async () => {
  await fc.assert(fc.asyncProperty(themes, size, async (theme, spacing) => {
    mermaid.initialize({ theme, securityLevel: 'strict', flowchart: { nodeSpacing: spacing } })
    const first = await mermaid.render('config-test', source)
    mermaid.initialize({ theme, securityLevel: 'strict', flowchart: { nodeSpacing: spacing + 50 } })
    const changed = await mermaid.render('config-test', source)
    expect(changed.svg).not.toBe(first.svg)
    const attempted = await mermaid.render('config-test',
      '---\nconfig:\n  securityLevel: loose\n  startOnLoad: true\n---\n' + source)
    expect(attempted.warnings.filter(w => w.code === 'CONFIG_SECURE_KEY').map(w => w.path).sort())
      .toEqual(['securityLevel', 'startOnLoad'])
  }), { numRuns: 40 })
})

it('按图传入配置与整站配置结果一致，样式和安全限制不会串到下一张图', async () => {
  const header = '---\nconfig:\n  securityLevel: loose\n  layout: elk\n---\n'
  await fc.assert(fc.asyncProperty(themes, size, async (theme, nodeSpacing) => {
    const site = { startOnLoad: false, securityLevel: 'strict' as const }
    const config = { ...site, theme, flowchart: { nodeSpacing },
      secure: ['secure', 'securityLevel', 'layout'], layout: 'layered' }
    mermaid.initialize(config)
    const expected = await mermaid.render('per-chart', header + source)
    mermaid.initialize(site)
    const original = await mermaid.render('per-chart', source)
    const current = await mermaid.render('per-chart', header + source, { config })
    expect(current.svg).toBe(expected.svg)
    expect(current.warnings.filter(w => w.code === 'CONFIG_SECURE_KEY').map(w => w.path).sort())
      .toEqual(['layout', 'securityLevel'])
    expect((await mermaid.render('per-chart', source)).svg).toBe(original.svg)
  }), { numRuns: 20 })
})
