import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mocked = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
  prepare: vi.fn().mockResolvedValue({ parse: { ast: { id: 'doc', range: { start: 0, end: 5 } } } }),
  renderSync(source: string, { id, config }: { id: string; config: unknown }) {
    return mocked.render(id, source, { config })
  },
  registerLayoutLoaders: vi.fn(),
  registerPlugins: vi.fn().mockResolvedValue(undefined),
  mermaidAPI: { defaultConfig: { secure: ['secure', 'securityLevel', 'maxEdges'] } },
}))
vi.mock('mermaid', () => ({ default: mocked }))
vi.mock('../utils/exportDiagram', () => ({
  getSvgDimensions: () => ({ x: 0, y: 0, width: 100, height: 50 }),
}))
import { renderMermaidDiagram } from './useMermaidRenderer'
import { readDiagramAppearance } from '../utils/diagramAppearance'

const lastConfig = () => mocked.render.mock.lastCall![2].config

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('document', { fonts: { ready: Promise.resolve() } })
  mocked.render.mockImplementation((id: string, source: string) => ({
    svg: `<svg id="${id}">${source}</svg>`,
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('渲染入口与原生配置集成', () => {
  it.each([
    'flowchart-elk LR',
    '---\nconfig:\n  layout: elk\n---\nflowchart TD',
    '%%{init: {"layout": "dagre"}}%%\nflowchart LR',
  ])('旧布局指令 %s 保留源码，仅执行分层排版', async header => {
    const source = header + '\n A --> B'
    await renderMermaidDiagram(source, 'default')
    const config = lastConfig()
    expect(config.layout).toBe('studio-layered')
    expect(config.secure).toContain('layout')
    expect(mocked.render.mock.lastCall![1]).toBe(source)
  })
  it('系统字体就绪时跳过布局读取，有字体加载时等待后再绘图', async () => {
    let finish!: () => void
    const ready = new Promise<void>(resolve => { finish = resolve })
    const read = vi.fn(() => ready)
    const fonts = { status: 'loaded', get ready() { return read() } }
    vi.stubGlobal('document', { fonts })
    await renderMermaidDiagram('graph LR\n IdleFont', 'default')
    expect(read).not.toHaveBeenCalled()
    fonts.status = 'loading'
    const rendering = renderMermaidDiagram('graph LR\n PendingFont', 'default')
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
    expect(mocked.render).toHaveBeenCalledOnce()
    finish()
    await rendering
    expect(mocked.render).toHaveBeenCalledTimes(2)
  })
  it('旧文档的排版标记不选择额外引擎或产生重复缓存', async () => {
    const code = 'flowchart LR\n A --> B\n B --> C'
    const old = readDiagramAppearance({ engine: 'elk' })
    await renderMermaidDiagram(code, 'default', 'source', old)
    expect(lastConfig().layout).toBe('studio-layered')
    await renderMermaidDiagram(code, 'default')
    expect(mocked.render).toHaveBeenCalledTimes(1)
    expect(old.engine).toBe('elk')
  })
  it('每个任务使用提交时的参数快照，不被之后的微调改变', async () => {
    const settings = readDiagramAppearance({ width: 280, fontSize: 18 })
    const pending = renderMermaidDiagram('flowchart TD\n A --> B', 'default', 'horizontal', settings)
    settings.width = 500
    await pending
    expect(lastConfig()).toEqual(
      expect.objectContaining({
        securityLevel: 'strict',
        secure: expect.arrayContaining([...mocked.mermaidAPI.defaultConfig.secure, 'htmlLabels']),
        flowchart: expect.objectContaining({ wrappingWidth: 280 }),
        themeVariables: expect.objectContaining({ fontSize: '18px' }),
      }),
    )
    expect(mocked.render.mock.calls[0][1]).toContain('flowchart LR')
  })
  it('不同任务使用独立配置，保留严格模式并恢复自动配置', async () => {
    await renderMermaidDiagram('flowchart LR\n A', 'default', 'source', readDiagramAppearance({ width: 280 }))
    expect(lastConfig().flowchart.wrappingWidth).toBe(280)
    mocked.initialize.mockClear() // This test can be the first import of the lazy engine.
    await renderMermaidDiagram('flowchart LR\n B', 'dark')
    const second = lastConfig()
    expect(mocked.initialize).not.toHaveBeenCalled()
    expect(second.theme).toBe('dark')
    expect(second.securityLevel).toBe('strict')
    expect(second.flowchart.wrappingWidth).toBeUndefined()
  })
  it('过期的排队请求不进入 Mermaid', async () => {
    const controller = new AbortController()
    const pending = renderMermaidDiagram(
      'flowchart LR\n A',
      'default',
      'source',
      readDiagramAppearance(null),
      { signal: controller.signal },
    )
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    await rejected
    expect(mocked.initialize).not.toHaveBeenCalled()
    expect(mocked.render).not.toHaveBeenCalled()
  })
  it('渲染失败后仍可处理新图，并为每次渲染生成独立 SVG 标识', async () => {
    mocked.prepare.mockRejectedValueOnce(new Error('syntax'))
    await expect(renderMermaidDiagram('bad', 'default')).rejects.toThrow('syntax')
    const first = await renderMermaidDiagram('flowchart LR\n A', 'default')
    const second = await renderMermaidDiagram('flowchart LR\n A', 'default')
    expect(first.svg).not.toBe(second.svg)
    expect(first.dimensions.width).toBe(100)
  })
})

describe('SVG 缓存与并发', () => {
  it('同时请求仅渲染一次，样式、箭头引用和尺寸副本彼此独立', async () => {
    const source = 'flowchart LR\n CacheA --> CacheB'
    mocked.render.mockImplementationOnce(async (id: string) => ({
      svg: `<svg id="${id}"><style>#${id}{}</style><marker id="${id}-end"/><path marker-end="url(#${id}-end)"/></svg>`,
    }))
    const [first, second] = await Promise.all([
      renderMermaidDiagram(source, 'default'),
      renderMermaidDiagram(source, 'default'),
    ])
    expect(mocked.render).toHaveBeenCalledOnce()
    const id = second.svg.match(/id="([^"]+)"/)![1]
    expect(first.svg).not.toContain(id)
    expect(second.svg).toContain(`#${id}{}`)
    expect(second.svg).toContain(`id="${id}-end"`)
    expect(second.svg).toContain(`url(#${id}-end)`)
    first.dimensions.width = 1
    const exported = await renderMermaidDiagram(source, 'default', 'source', undefined, {
      priority: 'export',
    })
    expect(exported.dimensions.width).toBe(100)
    expect(exported.svg).toBe(first.svg)
    expect(second.exportSvg).toBe(first.svg)
    const thumbnail = await renderMermaidDiagram(source, 'default', 'source', undefined, {
      priority: 'thumbnail',
    })
    expect(thumbnail.svg).toBe(second.exportSvg)
    const cancelled = AbortSignal.abort()
    await expect(
      renderMermaidDiagram(source, 'default', 'source', undefined, { signal: cancelled }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(mocked.render).toHaveBeenCalledOnce()
  })
  it('更改源码、布局、主题和排版均不能命中原图', async () => {
    const source = 'flowchart TD\n Keys'
    await renderMermaidDiagram(source, 'default')
    await renderMermaidDiagram(source + '2', 'default')
    await renderMermaidDiagram(source, 'dark')
    await renderMermaidDiagram(source, 'default', 'vertical')
    await renderMermaidDiagram(source, 'default', 'source', readDiagramAppearance({ fontSize: 24 }))
    expect(mocked.render).toHaveBeenCalledTimes(5)
  })
  it('失败、正在加载的字体和依赖日期的甘特图不进入缓存', async () => {
    mocked.prepare.mockRejectedValueOnce(new Error('retry'))
    await expect(renderMermaidDiagram('retry', 'default')).rejects.toThrow('retry')
    await renderMermaidDiagram('retry', 'default')
    for (let i = 0; i < 2; i++) await renderMermaidDiagram('gantt\n title demo', 'default')
    vi.stubGlobal('document', { fonts: { status: 'loading', ready: Promise.resolve() } })
    for (let i = 0; i < 2; i++) await renderMermaidDiagram('graph TD\n Font', 'default')
    expect(mocked.prepare).toHaveBeenCalledTimes(4) // failure, retry and two uncached Gantt renders
    expect(mocked.render).toHaveBeenCalledTimes(5)
  })
})

it('脑图布局保留保护配置，源码明确指定时仍按源码', async () => {
  const code = 'mindmap\n 根\n  分支'
  for (const mode of ['tree', 'radial', 'source'] as const) {
    await renderMermaidDiagram(code, 'default', mode)
    const config = lastConfig()
    expect(config.secure).toEqual(expect.arrayContaining([...mocked.mermaidAPI.defaultConfig.secure, 'htmlLabels', 'layout']))
    expect(config.layout).toBe(mode === 'tree' ? 'studio-layered' : 'studio-radial')
    expect(mocked.render.mock.lastCall![1]).toBe(code)
  }
  const explicit = '---\nconfig:\n  layout: dagre\n---\n' + code
  await renderMermaidDiagram(explicit, 'default', 'source')
  expect(lastConfig().secure).not.toContain('layout')
  expect(lastConfig().layout).toBeUndefined()
  expect(mocked.mermaidAPI.defaultConfig.secure).toEqual(['secure', 'securityLevel', 'maxEdges'])
})

it.each(['elk', 'elk.layered'])('旧脑图 %s 保持树形，仍可手动切换放射状', async layout => {
  const source = '%%{init: {"layout":"' + layout + '"}}%%\nmindmap\n  中心\n    分支'
  for (const mode of ['source', 'radial', 'tree'] as const) {
    await renderMermaidDiagram(source, 'default', mode)
    expect(lastConfig().layout).toBe(mode === 'radial' ? 'studio-radial' : 'studio-layered')
    expect(mocked.render.mock.lastCall![1]).toBe(source)
  }
})

it('手绘与标准缓存隔离，源码画风优先，非流程图保持原样', async () => {
  const source = 'flowchart LR\n H[手绘测试] -.-> Y{申请通过}'
  const hand = readDiagramAppearance({ look: 'handDrawn' })
  await renderMermaidDiagram(source, 'default', 'source', hand)
  expect(lastConfig()).toEqual(expect.objectContaining({ look: 'handDrawn', handDrawnSeed: 42 }))
  await renderMermaidDiagram(source, 'default')
  expect(lastConfig().look).not.toBe('handDrawn')
  await renderMermaidDiagram(source, 'default', 'source', hand)
  expect(mocked.render).toHaveBeenCalledTimes(2)
  for (const code of ['sequenceDiagram\n A->>B:你好', '---\nconfig:\n  look: classic\n---\n' + source, '%%{init: {"look":"classic"}}%%\n' + source]) {
    await renderMermaidDiagram(code, 'default', 'source', hand)
    expect(lastConfig().look).not.toBe('handDrawn')
  }
})
