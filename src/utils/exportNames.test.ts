import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { canRetryBatch, diagramName, downloadBase } from './exportNames'
import { extractMermaidBlocks } from './extractMermaidBlocks'

describe('图表下载名称', () => {
  it('单图使用文档名，图集加入原始序号与图块标题', () => {
    expect(diagramName('打款规则', null, 0, 1)).toBe('打款规则')
    expect(diagramName('退款操作手册', '审批路径', 0, 3)).toBe('退款操作手册-01-审批路径')
    expect(diagramName('退款操作手册', null, 13, 24)).toBe('退款操作手册-14')
  })
  it('清理路径、非法字符、重复扩展名及 Windows 保留名', () => {
    expect(downloadBase('../退款:<a>/  .svg.PNG')).toBe('-退款--a--')
    expect(downloadBase('CON.txt')).toBe('_CON.txt')
    expect(downloadBase('lPt1')).toBe('_lPt1')
    expect(downloadBase('...  ', '原名')).toBe('原名')
    expect(downloadBase(' 报表. .  ')).toBe('报表')
    expect(downloadBase('😀'.repeat(100))).toHaveLength(110)
  })
  it('任意输入都可按 UTF-8 保存，两种格式使用相同的安全文件名', () => {
    fc.assert(fc.property(fc.string({ unit: 'grapheme', maxLength: 110 }), fc.nat(), (value, i) => {
      const name = diagramName(value.repeat(5), value.repeat(4), i, i + 2)
      const bytes = new TextEncoder().encode(name + '.png')
      expect(bytes.length).toBeLessThan(255)
      expect(new TextDecoder().decode(bytes)).toBe(name + '.png')
      expect(name).not.toMatch(/[\\/:*?"<>|\u0000-\u001f\u007f]|[. ]$/)
    }))
  })
  it('同名图块只允许修好的原位失败项重试，数量和顺序变动时要求重新打包', () => {
    const block = (label: string) => '# 同名\n~~~mermaid\nflowchart TD\nA[' + label + '\n~~~\n'
    const blocks = extractMermaidBlocks(block('对]') + block('错'))
    const report = { blocks, failures: [{ index: 1, title: '同名', message: '错误' }] }
    expect(canRetryBatch(report, extractMermaidBlocks(block('对]') + block('修复]')))).toBe(true)
    expect(canRetryBatch(report, blocks.slice().reverse())).toBe(false)
    expect(canRetryBatch(report, blocks.slice(1))).toBe(false)
  })
})
