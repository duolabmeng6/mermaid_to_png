import { afterEach, expect, it } from 'vitest'
import * as fc from 'fast-check'
import mermaid from 'mermaid'

// Exercise the real engine, including the configuration snapshot in the pnpm patch.
const api = mermaid.mermaidAPI
const theme = fc.constantFrom('base', 'dark', 'forest', 'neutral', 'default', 'redux-dark-color')
const size = fc.integer({ min: 8, max: 160 })

afterEach(() => {
  mermaid.initialize({ startOnLoad: false })
  api.reset()
})

it('逐个图形读取的配置与站点合并结果一致，修改读取值不影响后续图形', async () => {
  await fc.assert(
    fc.property(theme, size, size, fc.boolean(), (theme, nodeSpacing, rankSpacing, useMaxWidth) => {
      mermaid.initialize({
        theme,
        securityLevel: 'strict',
        htmlLabels: false,
        flowchart: { nodeSpacing, rankSpacing, useMaxWidth },
        themeVariables: { fontSize: nodeSpacing + 'px', primaryColor: '#123456' },
        dompurifyConfig: { ADD_TAGS: ['text', 'circle'] },
      })
      api.reset()
      const expected = api.getSiteConfig()
      const config = api.getConfig()
      expect(config).toStrictEqual(expected)
      config.theme = 'null'
      config.flowchart!.nodeSpacing = -1
      config.themeVariables.primaryColor = 'changed'
      config.secure!.length = 0
      const tags = config.dompurifyConfig!.ADD_TAGS
      if (!Array.isArray(tags)) throw Error('Expected an array')
      tags.push('changed')
      expect(api.getConfig()).toStrictEqual(expected)
      expect(api.getSiteConfig()).toStrictEqual(expected)
    }),
    { numRuns: 40 },
  )
})

it('设置指令、重置和更新站点时立即切换配置，指令不能覆盖受保护的键', async () => {
  await fc.assert(
    fc.property(theme, theme, size, (initial, selected, spacing) => {
      mermaid.initialize({ theme: initial, securityLevel: 'strict', flowchart: { nodeSpacing: spacing } })
      expect(api.getConfig().theme).toBe(initial)
      const site = api.getSiteConfig()
      const changed = api.setConfig({
        theme: selected,
        securityLevel: 'loose',
        flowchart: { nodeSpacing: spacing + 1 },
      })
      expect(changed.theme).toBe(selected)
      expect(changed.securityLevel).toBe('strict')
      expect(changed.flowchart?.nodeSpacing).toBe(spacing + 1)
      changed.flowchart!.nodeSpacing = -1
      expect(api.getConfig().flowchart?.nodeSpacing).toBe(spacing + 1)
      expect(api.getSiteConfig()).toStrictEqual(site)
      api.reset()
      expect(api.getConfig()).toStrictEqual(site)
      api.updateSiteConfig({ flowchart: { nodeSpacing: spacing + 2 } })
      expect(api.getConfig().flowchart?.nodeSpacing).toBe(spacing + 2)
      expect(api.getConfig()).toStrictEqual(api.getSiteConfig())
    }),
    { numRuns: 40 },
  )
})
