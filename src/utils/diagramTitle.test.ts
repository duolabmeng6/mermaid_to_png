import { describe, expect, it } from 'vitest'
import { assistantDocumentTitle, mindmapTitle, suggestedDiagramTitle } from './diagramTitle'

describe('文档名、图片名和演示标题使用同一个中心主题', () => {
  const fenced = '~~~mermaid\n---\nconfig:\n  layout: dagre\n---\nmindmap\n  root(("出差报销指南"))\n    交通费\n~~~'
  it('去掉语法定界符，并保留用户有意输入的引号、连字符和括号', () => {
    expect(suggestedDiagramTitle(fenced)).toBe('出差报销指南')
    expect(mindmapTitle('mindmap\n  name["-差旅 &amp; &quot;试行&quot; (一)-"]')).toBe('-差旅 & "试行" (一)-')
    expect(mindmapTitle('mindmap\n  %% 注释\n  root(("交通<br/>住宿（2026）")):::travel')).toBe('交通 住宿（2026）')
    expect(mindmapTitle('mindmap\n  出差指南\n    子主题')).toBe('出差指南')
  })
  it('另存助手结果优先取图内标题和中心主题，跳过流程起点、裸 ID 和注释', () => {
    expect(assistantDocumentTitle('---\ntitle: 主管审批\n---\nflowchart TD\nA[提交报销申请]')).toBe('主管审批')
    expect(assistantDocumentTitle('mindmap\n  root((下半年计划))\n    销售')).toBe('下半年计划')
    expect(assistantDocumentTitle('flowchart TD\n%% B[合同]\nA([开始]) --> B --> C["提交差旅报销申请"]')).toBe('报销流程图')
    expect(assistantDocumentTitle('flowchart TD\nA --> B')).toBe('AI 图表')
    expect(assistantDocumentTitle('sequenceDiagram\n  A->>B: 新需求')).toBe('AI 图表')
  })
  it('不从带独立标题的 Markdown、图集或普通流程图自动取脑图名称', () => {
    expect(mindmapTitle('# 独立标题\n' + fenced)).toBeUndefined()
    expect(mindmapTitle(fenced + '\n' + fenced)).toBeUndefined()
    expect(mindmapTitle('flowchart LR\n  root((mindmap))')).toBeUndefined()
    expect(suggestedDiagramTitle('flowchart LR\n  id["提交申请"] --> B')).toBe('提交申请')
    expect(suggestedDiagramTitle('---\ntitle: 报销申请\n---\nflowchart LR\n  A[起点]')).toBe('报销申请')
  })
})
