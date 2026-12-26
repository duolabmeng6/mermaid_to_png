import { drawNamespace, officeFile, relationships, relNamespace, xmlText } from './officeFile'
import type { Bounds } from './officeDiagram'
import type { Point, SlideBox, SlideLink } from './slideDiagram'
import type { Slide } from './slideLayout'

const namespaces = ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="' +
  drawNamespace + '" xmlns:r="' + relNamespace + '"'
const emu = (px: number) => Math.round(px * 9525)
const fill = (color: string) => color ? '<a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill>' : '<a:noFill/>'
const preset = (shape: string) => '<a:prstGeom prst="' + shape + '"><a:avLst/></a:prstGeom>'
const font = '<a:latin typeface="Calibri"/><a:ea typeface="Noto Sans CJK SC"/><a:cs typeface="Arial"/>'

function transform(box: Bounds, flips = '') {
  return '<a:xfrm' + flips + '><a:off x="' + emu(box.x) + '" y="' + emu(box.y) + '"/><a:ext cx="' +
    emu(box.width) + '" cy="' + emu(box.height) + '"/></a:xfrm>'
}
function identity(id: number, name: string) {
  return '<p:cNvPr id="' + id + '" name="' + xmlText(name.slice(0, 120)) + '"/>'
}

function shape(box: SlideBox, id: number) {
  const { text, color, bold, align } = box
  const size = Math.max(100,Math.round(box.font*75))
  const paragraphs = text.split('\n').map(line =>
    '<a:p><a:pPr algn="' + (align ? 'l' : 'ctr') + '"><a:lnSpc><a:spcPts val="' + Math.round(size*1.25) +
    '"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/></a:pPr>' +
    '<a:r><a:rPr lang="zh-CN" sz="' + size + '" b="' + (bold ? '1' : '0') + '">' + fill(color) + font +
    '</a:rPr><a:t>' + xmlText(line) + '</a:t></a:r></a:p>').join('')
  return '<p:sp><p:nvSpPr>' + identity(id, text || '装饰线') + '<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' +
    transform(box) + preset(box.figure) + fill(box.fill) + '<a:ln w="11430">' + fill(box.stroke) +
    '</a:ln></p:spPr>' + (text ? '<p:txBody><a:bodyPr anchor="ctr" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0">' +
    '<a:noAutofit/></a:bodyPr><a:lstStyle/>' + paragraphs + '</p:txBody>' : '') + '</p:sp>'
}

const nodeId = (index: number) => 2 + index
function anchor(node: SlideBox, p: Point) {
  const dx = (p.x-node.x) / node.width - .5, dy = (p.y-node.y) / node.height - .5
  const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 2 : 0)
  // Do not snap deliberately offset lines to the middle of a side.
  if ((side % 2 ? Math.abs(dy) * node.height : Math.abs(dx) * node.width) > 1) return null
  return node.figure === 'ellipse' ? side * 2 : side
}
function connector(link: SlideLink, nodes: SlideBox[], id: number) {
  const { from, to, points, arrow } = link
  const first = points[0], last = points.at(-1)!
  const x = Math.min(...points.map(p => p.x)), y = Math.min(...points.map(p => p.y))
  const width = Math.max(...points.map(p => p.x)) - x, height = Math.max(...points.map(p => p.y)) - y
  const bounds = { x,y,width,height }
  const straight = points.length === 2
  const flips = (first.x > last.x ? ' flipH="1"' : '') + (first.y > last.y ? ' flipV="1"' : '')
  const geometry = straight ? preset('line') :
    '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst>' +
    '<a:path w="' + Math.max(1,emu(width)) + '" h="' + Math.max(1,emu(height)) + '" fill="none">' +
    points.map((p, i) => {
      const tag = i ? 'lnTo' : 'moveTo'
      return '<a:' + tag + '><a:pt x="' + emu(p.x-x) + '" y="' + emu(p.y-y) + '"/></a:' + tag + '>'
    }).join('') + '</a:path></a:pathLst></a:custGeom>'
  const marker = (end: 'head' | 'tail', ch?: string) => {
    const type = ch === '>' || ch === '<' ? 'triangle' : ch === 'o' ? 'oval' : ch === 'x' ? 'diamond' : 'none'
    return '<a:' + end + 'End type="' + type + '" w="med" len="med"/>'
  }
  const name = identity(id, nodes[from].text + ' → ' + nodes[to].text)
  const body = '<p:spPr>' + transform(bounds, straight ? flips : '') +
    geometry + '<a:ln w="' + emu(link.weight) + '" cap="rnd">' + fill(link.color) +
    '<a:prstDash val="' + (link.dash ? 'dash' : 'solid') + '"/><a:round/>' +
    marker('head', arrow?.at(0)) + marker('tail', arrow?.at(-1)) + '</a:ln></p:spPr>'
  // Office reroutes a bent connector independently, sometimes right through
  // another node. Keep bends and return paths as editable vector freeforms.
  if (!straight) return '<p:sp><p:nvSpPr>' + name + '<p:cNvSpPr/><p:nvPr/></p:nvSpPr>' + body + '</p:sp>'
  const start = anchor(nodes[from],first), end = anchor(nodes[to],last)
  const refs = start === null || end === null ? '' :
    '<a:stCxn id="' + nodeId(from) + '" idx="' + start + '"/><a:endCxn id="' + nodeId(to) + '" idx="' + end + '"/>'
  return '<p:cxnSp><p:nvCxnSpPr>' + name + '<p:cNvCxnSpPr>' + refs +
    '</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>' + body + '</p:cxnSp>'
}

function picture(box: Bounds, id: number) {
  return '<p:pic><p:nvPicPr>' + identity(id, '图表') + '<p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
    '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
    '<p:spPr>' + transform(box) + preset('rect') + '</p:spPr></p:pic>'
}

function objects(slide: Slide) {
  let next = nodeId(slide.nodes.length)
  return slide.frames.map(frame => shape(frame, next++)).join('') +
    slide.links.map(link => connector(link, slide.nodes, next++)).join('') +
    slide.nodes.map((node,i) => shape(node, nodeId(i))).join('') +
    (slide.image ? picture(slide.image, next++) : '') +
    [...slide.labels, ...slide.captions].map(box => shape(box, next++)).join('')
}

const colors: Record<string,string> = {
  dk1: '182541', lt1: 'FFFFFF', dk2: '34456A', lt2: 'F6F7FE', accent1: '5046DA', accent2: '158974', accent3: 'AE405F',
  accent4: 'C56922', accent5: '2967C0', accent6: '7D44C8', hlink: '5550C8', folHlink: '813CA2',
}
function theme() {
  const scheme = Object.entries(colors).map(([tag,value]) => '<a:'+tag+'><a:srgbClr val="'+value+'"/></a:'+tag+'>').join('')
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  return '<a:theme xmlns:a="' + drawNamespace + '" name="Mermaid"><a:themeElements><a:clrScheme name="Mermaid">' +
    scheme + '</a:clrScheme><a:fontScheme name="Mermaid"><a:majorFont>' + font + '</a:majorFont><a:minorFont>' + font +
    '</a:minorFont></a:fontScheme><a:fmtScheme name="Mermaid"><a:fillStyleLst>' + solid.repeat(3) +
    '</a:fillStyleLst><a:lnStyleLst>' + [1,2,3].map(w => '<a:ln w="' + emu(w) + '">' + solid + '</a:ln>').join('') +
    '</a:lnStyleLst><a:effectStyleLst>' + '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) +
    '</a:effectStyleLst><a:bgFillStyleLst>' + solid.repeat(3) + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
}

function page(content = '', bg = '') {
  return '<p:cSld>' + (bg ? '<p:bg><p:bgPr>' + fill(bg) + '<a:effectLst/></p:bgPr></p:bg>' : '') +
    '<p:spTree><p:nvGrpSpPr>' + identity(1,'') + '<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' +
    content + '</p:spTree></p:cSld>'
}

export function powerPoint(slide: Slide, png?: Uint8Array) {
  if (!!slide.image !== !!png) throw new Error('图片未准备好')
  const parts: Record<string, string | Uint8Array> = {
    'ppt/presentation.xml': '<p:presentation' + namespaces + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/>' +
      '</p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/>' +
      '<p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
    'ppt/_rels/presentation.xml.rels': relationships([['slideMaster','slideMasters/slideMaster1.xml'],['slide','slides/slide1.xml']]),
    'ppt/theme/theme1.xml': theme(),
    'ppt/slideMasters/slideMaster1.xml': '<p:sldMaster' + namespaces + '>' + page() +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" ' +
      Object.keys(colors).slice(4).map(key => key+'="'+key+'"').join(' ') + '/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>',
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': relationships([['slideLayout','../slideLayouts/slideLayout1.xml'],['theme','../theme/theme1.xml']]),
    'ppt/slideLayouts/slideLayout1.xml': '<p:sldLayout' + namespaces + ' type="blank">' + page() + '</p:sldLayout>',
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': relationships([['slideMaster','../slideMasters/slideMaster1.xml']]),
    'ppt/slides/slide1.xml': '<p:sld' + namespaces + '>' + page(objects(slide), slide.background) + '</p:sld>',
    'ppt/slides/_rels/slide1.xml.rels': relationships([['slideLayout','../slideLayouts/slideLayout1.xml'],
      ...png ? [['image','../media/diagram.png'] as [string,string]] : []]),
  }
  if (png) parts['ppt/media/diagram.png'] = png
  return officeFile('ppt/presentation.xml','presentationml.presentation',parts,{
    'ppt/theme/theme1.xml': 'theme', 'ppt/slideMasters/slideMaster1.xml': 'presentationml.slideMaster',
    'ppt/slideLayouts/slideLayout1.xml': 'presentationml.slideLayout', 'ppt/slides/slide1.xml': 'presentationml.slide',
  })
}
