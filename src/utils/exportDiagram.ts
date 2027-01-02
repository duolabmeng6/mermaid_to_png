import { fileTime } from './documentTime'
import PngWorker from './png.worker?worker&inline'
import { metadataId } from './editableImage'
import { Zip, ZipPassThrough } from 'fflate'
import { downloadBase } from './exportNames'
import { RenderCache } from './renderCache'
import { pngScales, pngPaddings, type DiagramDimensions, type MermaidTheme, type PngPadding, type PngScale } from '../types/diagram'
import { getThemePreset } from '../data/themePresets'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink'
const MAX_CANVAS_EDGE = 16_384
const MAX_CANVAS_PIXELS = 64_000_000

export interface CanvasSize {
  width: number
  height: number
}

export function resolveBackgroundColor(
  background: 'theme' | 'white' | 'transparent',
  theme: MermaidTheme,
): string {
  if (background === 'transparent') return 'transparent'
  if (background === 'white') return '#ffffff'
  return getThemePreset(theme).backgroundColor
}

function measurePng({ width, height }: CanvasSize, scale: number, padding: PngPadding): CanvasSize | string {
  if (![width, height, scale].every(n => Number.isFinite(n) && n > 0)) return '图表尺寸无效，请重新渲染后再试。'
  width = Math.ceil((width + padding * 2) * scale)
  height = Math.ceil((height + padding * 2) * scale)
  if (width > MAX_CANVAS_EDGE || height > MAX_CANVAS_EDGE)
    return `导出尺寸 ${width} × ${height} px 超过浏览器限制，请降低 PNG 倍率。`
  if (width * height > MAX_CANVAS_PIXELS)
    return `导出图片包含过多像素（${width} × ${height}），请降低 PNG 倍率。`
  return { width, height }
}

export function calculateCanvasSize(dimensions: CanvasSize, scale: number, padding: PngPadding = 0) {
  const result = measurePng(dimensions, scale, padding)
  if (typeof result === 'string') throw new Error(result)
  return result
}

// Keep the requested padding whenever possible. If even 1× cannot fit,
// choose the largest smaller margin before deriving both dropdown lists.
export function getPngOptions(
  dimensions: CanvasSize | null,
  scale: PngScale,
  padding: PngPadding,
) {
  const fits = (s: PngScale, p: PngPadding) => !dimensions || typeof measurePng(dimensions, s, p) !== 'string'
  if (!fits(1, padding)) padding = pngPaddings.filter(p => p < padding && fits(1, p)).at(-1) ?? 0
  const scales = pngScales.filter(s => fits(s, padding))
  if (!scales.includes(scale)) scale = scales.at(-1) ?? 1
  const paddings = pngPaddings.filter(p => fits(scale, p))
  return { scales, paddings, scale, padding }
}

// Single exports and ZIP entries share the same pixel budget. Only the
// export uses a fractional scale. Document defaults remain in whole steps.
export function pngPlan(dimensions: CanvasSize, scale: PngScale, padding: PngPadding) {
  const requested = measurePng(dimensions, scale, padding)
  if (typeof requested !== 'string') return { ...requested, ratio: scale, scale, padding, adjusted: false }
  const safe = getPngOptions(dimensions, scale, padding)
  let ratio: number = safe.scale
  if (!safe.scales.length) {
    const { width, height } = dimensions
    // Rounding up two edges can add at most 2 * MAX_CANVAS_EDGE + 1 pixels.
    const pixels = MAX_CANVAS_PIXELS - 2 * MAX_CANVAS_EDGE - 1
    ratio = Math.min((MAX_CANVAS_EDGE - 1) / Math.max(width, height), Math.sqrt(pixels / width / height))
  }
  const size = calculateCanvasSize(dimensions, ratio, safe.padding)
  return { ...size, ratio, scale: safe.scale, padding: safe.padding, adjusted: true }
}

// Internal preview SVGs from Mermaid and the JSON writer have a numeric root
// viewBox. Read just that attribute. File exports still parse the complete XML.
export function getSvgDimensions(svg: string): DiagramDimensions {
  const root = /^<svg(?:\s+[\w:-]+="[^"]*")*?\s+viewBox="([^"]+)"/.exec(svg)
  return readViewBox(root?.[1]) ?? getDimensionsFromRoot(parseSvg(svg).documentElement)
}

export function prepareSvgForXmlParsing(svgSource: string): string {
  return svgSource
    .replace(/<br\s*\/?\s*>/gi, '<br/>')
    .replace(/<img\b([^>]*?)>/gi, (match, attributes: string) => {
      return attributes.trimEnd().endsWith('/') ? match : `<img${attributes}/>`
    })
    .replace(/&(nbsp|ensp|emsp|thinsp);/gi, (entity) => {
      const replacements: Record<string, string> = {
        '&nbsp;': '&#160;',
        '&ensp;': '&#8194;',
        '&emsp;': '&#8195;',
        '&thinsp;': '&#8201;',
      }
      return replacements[entity.toLowerCase()] ?? entity
    })
}

export function createDownloadName(extension: 'png' | 'svg' | 'zip', now = new Date()): string {
  const stamp = fileTime(now, true)
  return `mermaid-${stamp}.${extension}`
}

export function createBatchEntryName(title: string, index: number): string {
  const safeTitle = downloadBase(title.slice(0, 72).replace(/[\uD800-\uDBFF]$/, ''), '')
  const number = String(index + 1).padStart(2, '0')
  return `${number}-${safeTitle || `图表-${number}`}.png`
}

function svgFile(source: string) {
  return new Blob([source], { type: 'image/svg+xml;charset=utf-8' })
}

// Only for <img> and drawImage with our own Mermaid/JSON output. Give the
// browser intrinsic dimensions before it decodes the SVG, including JSON
// diagrams without a width. Downloadable SVGs still go through XML validation.
export function createRasterBlob(svg: string, { x, y, width, height }: DiagramDimensions, color = 'transparent') {
  const root = /^<svg(?:\s+[\w:-]+="[^"]*")*>/.exec(svg)?.[0]
  if (!root?.includes(` xmlns="${SVG_NAMESPACE}"`) || /\s(?:width=(?!"100%")|height=)/.test(root) || svg.includes('xlink:') || (color !== 'transparent' && !/^#[0-9a-f]{6}$/i.test(color)))
    return createSvgBlob(svg, color)
  const fixed = root.replace(' width="100%"', '').replace(/style="max-width:[\d.]+px;/, 'style="')
    .replace(/>$/, ` width="${width}" height="${height}">`)
  const rect = color === 'transparent' ? '' : `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${color}" data-export-background="true"/>`
  return svgFile(prepareSvgForXmlParsing(fixed + rect + svg.slice(root.length)))
}

export function downloadSvg(svgSource: string, backgroundColor: string, base: string, payload?: string): void {
  if (payload) {
    const end = svgSource.lastIndexOf('</svg>')
    if (end < 0) throw new Error('无法写入 SVG 源码包。')
    svgSource = svgSource.slice(0, end) + '<metadata id="' + metadataId + '">' + payload + '</metadata>' + svgSource.slice(end)
  }
  saveBlob(createSvgBlob(svgSource, backgroundColor), base + '.svg')
}

type Png = { blob: Blob; size: CanvasSize }
const pngCache = new RenderCache<Png>(16 * 1024 * 1024)
const encoding = new Map<string, Promise<Png>>()

export async function createPngBlob(
  svg: string, scale: number, background: string, padding: PngPadding = 0,
  prepared?: HTMLImageElement | Promise<HTMLImageElement>,
) {
  const key = `${scale}:${padding}:${background}\0${svg}`
  const { blob, size } = pngCache.get(key) ?? await (encoding.get(key) ?? start())
  return { blob, size: { ...size } }

  function start() {
    const task = encode().finally(() => encoding.delete(key))
    encoding.set(key, task)
    return task
  }

  async function encode() {
    // Thumbnails and standalone PNGs decode the same full-size SVG.
    const dimensions = getSvgDimensions(svg)
    const size = calculateCanvasSize(dimensions, scale, padding)
    const canvas = document.createElement('canvas')
    const alpha = !/^#[0-9a-f]{6}$/i.test(background)
    try {
      const image = prepared instanceof HTMLImageElement ? prepared : await (prepared ?? loadRaster(svg, dimensions))
      canvas.width = size.width
      canvas.height = size.height
      const ctx = canvas.getContext('2d', { alpha, willReadFrequently: true })
      if (!ctx) throw new Error('浏览器无法创建图片画布。')
      if (background !== 'transparent') {
        ctx.fillStyle = background
        ctx.fillRect(0, 0, size.width, size.height)
      }
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, padding * scale, padding * scale, dimensions.width * scale, dimensions.height * scale)
      const blob = await canvasToBlob(canvas, alpha)
      const png = { blob, size }
      pngCache.set(key, png, blob.size)
      return png
    } catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') {
        throw new Error('图表包含浏览器不允许导出的外部资源，请移除远程图片或字体后重试。')
      }
      throw error
    } finally { canvas.width = 0 }
  }
}

// Entries are immutable. Do not keep bytes alive after their PNG is evicted.
const zipBytes = new WeakMap<Blob, Uint8Array>()

export function createZipArchive() {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const archive = new Zip()
  const result = new Promise<Blob>((resolve, reject) => {
    archive.ondata = (error, chunk, final) => {
      if (error) return reject(error)
      // ZipPassThrough forwards our private byte arrays. Retain their views
      // until the final Blob snapshots them instead of copying every entry.
      chunks.push(chunk as Uint8Array<ArrayBuffer>)
      if (final) resolve(new Blob(chunks, { type: 'application/zip' }))
    }
  })

  return {
    async addFile(fileName: string, content: Blob | string) {
      const data = typeof content === 'string' ? new TextEncoder().encode(content)
        : zipBytes.get(content) ?? new Uint8Array(await content.arrayBuffer())
      if (typeof content !== 'string') zipBytes.set(content, data)
      const entry = new ZipPassThrough(fileName)
      archive.add(entry)
      entry.push(data, true)
    },
    async finish(fileName = createDownloadName('zip')) {
      archive.end()
      const blob = await result
      saveBlob(blob, fileName)
      return blob.size
    },
  }
}

function parseSvg(svgSource: string): XMLDocument {
  if (!svgSource.trim()) throw new Error('没有可导出的图表。')

  const xmlSafeSource = prepareSvgForXmlParsing(svgSource)
  const documentNode = new DOMParser().parseFromString(xmlSafeSource, 'image/svg+xml')
  if (documentNode.querySelector('parsererror')) {
    throw new Error('SVG 内容解析失败，请重新渲染后再试。')
  }

  const root = documentNode.documentElement
  if (root.localName !== 'svg') throw new Error('渲染结果不是有效的 SVG。')
  return documentNode
}

function readViewBox(value?: string | null) {
  const box = value?.trim().split(/[\s,]+/).map(Number)
  if (box?.length !== 4 || !box.every(Number.isFinite)) return
  const [x, y, width, height] = box
  if (width > 0 && height > 0) return { x, y, width, height }
}

function getDimensionsFromRoot(root: Element): DiagramDimensions {
  const box = readViewBox(root.getAttribute('viewBox'))
  if (box) return box
  const width = parseLength(root.getAttribute('width'))
  const height = parseLength(root.getAttribute('height'))
  if (width > 0 && height > 0) return { x: 0, y: 0, width, height }

  throw new Error('无法读取图表尺寸，请检查 Mermaid 内容后重试。')
}

function parseLength(value: string | null): number {
  if (!value) return 0
  const numeric = Number.parseFloat(value)
  return Number.isFinite(numeric) ? numeric : 0
}

export function exportSvgDocument(svgSource: string, backgroundColor: string) {
  const documentNode = parseSvg(svgSource)
  const root = documentNode.documentElement as unknown as SVGSVGElement
  const dimensions = getDimensionsFromRoot(root)

  root.setAttribute('xmlns', SVG_NAMESPACE)
  root.setAttribute('xmlns:xlink', XLINK_NAMESPACE)
  root.setAttribute('width', String(dimensions.width))
  root.setAttribute('height', String(dimensions.height))
  root.style.removeProperty('max-width')
  root.style.removeProperty('width')

  if (backgroundColor !== 'transparent') {
    const backgroundRect = documentNode.createElementNS(SVG_NAMESPACE, 'rect')
    backgroundRect.setAttribute('x', String(dimensions.x))
    backgroundRect.setAttribute('y', String(dimensions.y))
    backgroundRect.setAttribute('width', String(dimensions.width))
    backgroundRect.setAttribute('height', String(dimensions.height))
    backgroundRect.setAttribute('fill', backgroundColor)
    backgroundRect.setAttribute('data-export-background', 'true')
    root.insertBefore(backgroundRect, root.firstChild)
  }

  return documentNode
}

export function createSvgBlob(svgSource: string, backgroundColor: string): Blob {
  const documentNode = exportSvgDocument(svgSource, backgroundColor)
  const serialized = new XMLSerializer().serializeToString(documentNode)
  return svgFile(`<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`)
}

export async function loadRaster(source: string, dimensions: DiagramDimensions) {
  const url = URL.createObjectURL(createRasterBlob(source, dimensions))
  try { return await loadSvgImage(url) }
  finally { URL.revokeObjectURL(url) }
}

export function loadSvgImage(url: string) {
  const image = new Image()
  return new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('浏览器无法读取渲染后的 SVG，请检查是否包含外部资源。'))
    image.src = url
  })
}

// Chromium can postpone native encoding for seconds during continuous input.
// Each in-flight image owns its canvas. Late retries cannot read the next ZIP entry.
function canvasToBlob(canvas: HTMLCanvasElement, alpha: boolean) {
  let worker: Worker | undefined, timer: number | undefined
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('PNG 图片生成失败，请降低导出倍率后重试。'))
    }, 'image/png')
    if (canvas.width * canvas.height > 8_000_000 || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return
    timer = window.setTimeout(async () => {
      try {
        worker = new PngWorker()
        worker.onerror = event => event.preventDefault()
        worker.onmessage = ({ data }) => { if (data instanceof Blob) resolve(data) }
        const image = await createImageBitmap(canvas)
        if (worker) worker.postMessage({ image, alpha }, [image])
        else image.close()
      } catch { /* Workers are optional. The original snapshot is still pending. */ }
    }, 180)
  }).finally(() => {
    clearTimeout(timer)
    worker?.terminate()
    worker = undefined
  })
}

export function saveBlob(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = fileName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000)
}
