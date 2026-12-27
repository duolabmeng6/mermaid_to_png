import { describe, expect, it } from 'vitest'
import { mindmapTitle, suggestedDiagramTitle } from './diagramTitle'

describe('文档名、图片名和演示标题使用同一个中心主题', () => {
  const fenced = '~~~mermaid\n---\nconfig:\n  layout: dagre\n---\nmindmap\n  root(("出差报销指南"))\n    交通费\n~~~'
  it('去掉语法定界符，并保留用户有意输入的引号、连字符和括号', () => {
    expect(suggestedDiagramTitle(fenced)).toBe('出差报销指南')
    expect(mindmapTitle('mindmap\n  name["-差旅 &amp; &quot;试行&quot; (一)-"]')).toBe('-差旅 & "试行" (一)-')
    expect(mindmapTitle('mindmap\n  %% 注释\n  root(("交通<br/>住宿（2026）")):::travel')).toBe('交通 住宿（2026）')
    expect(mindmapTitle('mindmap\n  出差指南\n    子主题')).toBe('出差指南')
  })
  it('不从带独立标题的 Markdown、图集或普通流程图自动取脑图名称', () => {
    expect(mindmapTitle('# 独立标题\n' + fenced)).toBeUndefined()
    expect(mindmapTitle(fenced + '\n' + fenced)).toBeUndefined()
    expect(mindmapTitle('flowchart LR\n  root((mindmap))')).toBeUndefined()
    expect(suggestedDiagramTitle('flowchart LR\n  id["提交申请"] --> B')).toBe('提交申请')
    expect(suggestedDiagramTitle('---\ntitle: 报销申请\n---\nflowchart LR\n  A[起点]')).toBe('报销申请')
  })
})
