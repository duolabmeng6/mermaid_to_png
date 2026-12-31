import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  calculateCanvasSize,
  pngPlan,
  createBatchEntryName,
  createDownloadName,
  createRasterBlob,
  createZipArchive,
  getSvgDimensions,
  prepareSvgForXmlParsing,
  resolveBackgroundColor,
} from './exportDiagram'

afterEach(() => vi.unstubAllGlobals())

describe('预览根画布', () => {
  it('不创建 XML 树也能读取分数、负原点和混合分隔符', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" id="图" viewBox="-5.5, 2 100.25 40"><svg viewBox="0 0 1 1"/></svg>'
    expect(getSvgDimensions(svg)).toEqual({ x: -5.5, y: 2, width: 100.25, height: 40 })
  })
  it.each(['', ' width="100%" style="max-width:90px;fill:red"'])('图片按真实宽高解码，保留内部图形 %s', async attrs => {
    const inner = '<svg width="100%" height="12"><text>A&nbsp;B</text></svg>'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 0 90.5 40"${attrs}>${inner}</svg>`
    const file = createRasterBlob(svg, getSvgDimensions(svg))
    const xml = await file.text()
    expect(xml).toContain(' width="90.5" height="40">')
    expect(xml).toContain(inner.replace('&nbsp;', '&#160;'))
    const colored = await createRasterBlob(svg, getSvgDimensions(svg), '#f8FaFc').text()
    expect(colored).toContain('><rect x="-1" y="0" width="90.5" height="40" fill="#f8FaFc" data-export-background="true"/><svg')
    expect(xml).not.toContain('data-export-background')
    expect(xml).not.toContain('max-width')
    if (attrs) expect(xml).toContain('style="fill:red"')
  })
  it.each(['white', '#fff', '#abc123" data-test="x'])('非六位颜色 %s 由 XML API 处理', color => {
    vi.stubGlobal('DOMParser', class { parseFromString() { throw new Error('fallback') } })
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 30"></svg>'
    expect(() => createRasterBlob(svg, getSvgDimensions(svg), color)).toThrow('fallback')
  })
  it.each(['width="90"', 'height="100%"', `aria-label='width="100%"'`, 'xlink:href="#n"'])(
    '非标准尺寸或命名空间仍交给 XML 处理 %s', attrs => {
      vi.stubGlobal('DOMParser', class { parseFromString() { throw new Error('fallback') } })
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}></svg>`
      expect(() => createRasterBlob(svg, { x: 0, y: 0, width: 80, height: 30 })).toThrow('fallback')
    })
  it.each(['<svg><svg viewBox="0 0 1 1"/></svg>', '<svg viewBox="0 0 0 1"/>',
    '<svg viewBox="0 NaN 1 1"/>', `<svg aria-label=' viewBox="0 0 9 9"'/>`])('异常根属性回退到完整解析 %s', svg => {
    vi.stubGlobal('DOMParser', class { parseFromString() { throw new Error('fallback') } })
    expect(() => getSvgDimensions(svg)).toThrow('fallback')
  })
})

describe('calculateCanvasSize', () => {
  it('按指定倍率生成整数像素尺寸', () => {
    expect(calculateCanvasSize({ width: 320.2, height: 180.1 }, 3)).toEqual({
      width: 961,
      height: 541,
    })
  })

  it('将四周留白计入最终尺寸并随倍率缩放', () => {
    expect(calculateCanvasSize({ width: 320.2, height: 180.1 }, 3, 32)).toEqual({
      width: 1153,
      height: 733,
    })
  })

  it('拒绝超过浏览器安全边界的尺寸', () => {
    expect(() => calculateCanvasSize({ width: 5_000, height: 2_000 }, 4)).toThrow(
      '超过浏览器限制',
    )
    expect(() => calculateCanvasSize({ width: 16_300, height: 100 }, 1, 64)).toThrow(
      '超过浏览器限制',
    )
  })

  it('自动调整只改变导出所用的倍率和留白，整倍不可用时保留整张图', () => {
    const medium = { width: 5486, height: 931 }
    expect(pngPlan(medium, 3, 32)).toMatchObject({ adjusted: true, ratio: 2, width: 11100, height: 1990, padding: 32 })
    expect(pngPlan(medium, 2, 32)).toMatchObject({ adjusted: false })
    for (const dimensions of [{ width: 50, height: 38000 }, { width: 16526, height: 63 }, { width: 12000, height: 9000 }]) {
      const { width, height, ratio, padding } = pngPlan(dimensions, 3, 32)
      expect(ratio).toBeLessThan(1)
      expect(padding).toBe(0)
      expect(width * height).toBeLessThanOrEqual(64_000_000)
      expect(Math.max(width, height)).toBeLessThanOrEqual(16384)
      expect(width).toBe(Math.ceil(dimensions.width * ratio))
      expect(height).toBe(Math.ceil(dimensions.height * ratio))
    }
  })

  it('拒绝无效尺寸', () => {
    expect(() => calculateCanvasSize({ width: 0, height: 100 }, 2)).toThrow('图表尺寸无效')
  })
})

describe('导出辅助方法', () => {
  it('生成可排序的文件名', () => {
    expect(createDownloadName('svg', new Date(2026, 7, 28, 9, 5, 7))).toBe(
      'mermaid-20260828-090507.svg',
    )
  })

  it('为批量导出生成安全且有序的图片名', () => {
    expect(createBatchEntryName('行业/纠偏：门店?', 0)).toBe('01-行业-纠偏：门店-.png')
    expect(createBatchEntryName('   ', 8)).toBe('09-图表-09.png')
  })

  it('生成可读取且支持中文文件名的 ZIP', async () => {
    let savedBlob: Blob | undefined
    const anchor = {
      href: '',
      download: '',
      style: { display: '' },
      click: vi.fn(),
      remove: vi.fn(),
    }
    vi.stubGlobal('document', {
      createElement: () => anchor,
      body: { appendChild: vi.fn() },
    })
    vi.stubGlobal('URL', {
      createObjectURL: (blob: Blob) => {
        savedBlob = blob
        return 'blob:test'
      },
      revokeObjectURL: vi.fn(),
    })
    vi.stubGlobal('window', { setTimeout: vi.fn() })

    const archive = await createZipArchive()
    await archive.addFile('01-行业纠偏型.txt', '内容正常')
    await archive.finish('全部图表.zip')

    expect(anchor.download).toBe('全部图表.zip')
    expect(anchor.click).toHaveBeenCalledOnce()
    expect(savedBlob).toBeInstanceOf(Blob)
    const files = unzipSync(new Uint8Array(await savedBlob!.arrayBuffer()))
    expect(strFromU8(files['01-行业纠偏型.txt'])).toBe('内容正常')
  })

  it('主题背景会跟随深色主题', () => {
    expect(resolveBackgroundColor('theme', 'dark')).toBe('#333333')
    expect(resolveBackgroundColor('theme', 'forest')).toBe('#ffffff')
    expect(resolveBackgroundColor('transparent', 'dark')).toBe('transparent')
  })

  it('精选主题导出时使用对应背景色', () => {
    expect(resolveBackgroundColor('theme', 'business-blue')).toBe('#f8fafc')
    expect(resolveBackgroundColor('theme', 'twilight-violet')).toBe('#faf7ff')
    expect(resolveBackgroundColor('white', 'sunset-orange')).toBe('#ffffff')
  })

  it('将 Mermaid 的 HTML 空元素转换为可解析的 XML', () => {
    const source = '<svg><foreignObject><div>第一行<br>第二行<img src="x"></div></foreignObject></svg>'
    expect(prepareSvgForXmlParsing(source)).toBe(
      '<svg><foreignObject><div>第一行<br/>第二行<img src="x"/></div></foreignObject></svg>',
    )
  })

  it('将常见 HTML 空白实体转换为 XML 数字实体', () => {
    expect(prepareSvgForXmlParsing('<text>A&nbsp;B&ensp;C</text>')).toBe(
      '<text>A&#160;B&#8194;C</text>',
    )
  })
})
