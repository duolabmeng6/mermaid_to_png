import { sopHeadings, sopRows, type Sop } from './flowSop'
import { drawNamespace, officeFile, relationships, relNamespace, xmlText } from './officeFile'

const ink = '192541', blue = '433DB9', muted = '4A5B73'
function paragraph(text: string, size = 21, color = ink, bold = false, after = 80) {
  const content = text.split(/\r?\n/).map(line => '<w:t xml:space="preserve">' + xmlText(line) + '</w:t>').join('<w:br/>')
  return '<w:p><w:pPr><w:spacing w:after="' + after + '" w:line="300" w:lineRule="auto"/></w:pPr>' +
    '<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="SimSun"/>' +
    (bold ? '<w:b/>' : '') + '<w:color w:val="' + color + '"/><w:sz w:val="' + size + '"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr>' + content + '</w:r></w:p>'
}
// A4 text area in twips. Allow for 110 on each side and a full branch destination.
const widths = [660, 1880, 1240, 2640, 3726]
function table(sop: Sop, notes: boolean) {
  const rows = [sopHeadings(), ...sopRows(sop, notes)].map((row, i) => {
    const bg = !i ? '413BA3' : i % 2 ? 'F1F4FD' : 'F9FBFF'
    const cells = row.map((value, col) => {
      const title = !i || col < 2
      return '<w:tc><w:tcPr><w:tcW w:w="' + widths[col] + '" w:type="dxa"/><w:shd w:val="clear" w:fill="' + bg +
        '"/><w:vAlign w:val="center"/></w:tcPr>' + paragraph(value, 20, !i ? 'FFFFFF' : !col ? blue : title ? ink : muted, title, 0) + '</w:tc>'
    }).join('')
    return '<w:tr><w:trPr><w:cantSplit/>' + (!i ? '<w:tblHeader/>' : '') + '</w:trPr>' + cells + '</w:tr>'
  }).join('')
  const cells = ['top','left','bottom','right'].map(side => '<w:' + side + ' w:w="110" w:type="dxa"/>').join('')
  const cols = widths.map(w => '<w:gridCol w:w="' + w + '"/>').join('')
  return '<w:tbl><w:tblPr><w:tblW w:w="10146" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar>' + cells +
    '</w:tblCellMar></w:tblPr><w:tblGrid>' + cols + '</w:tblGrid>' + rows + '</w:tbl>'
}

interface Figure { bytes: Uint8Array; width: number; height: number }
function drawing(image: Figure) {
  const factor = Math.min(6_250_000 / image.width, 8_900_000 / image.height)
  const extent = 'cx="' + Math.round(image.width * factor) + '" cy="' + Math.round(image.height * factor) + '"'
  const picture = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
  return '<w:p><w:pPr><w:pageBreakBefore/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>' +
    '<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent ' + extent +
    '/><wp:docPr id="1" name="流程全图"/><a:graphic><a:graphicData uri="' + picture + '">' +
    '<pic:pic xmlns:pic="' + picture + '"><pic:nvPicPr><pic:cNvPr id="1" name="流程全图"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ' + extent + '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
}
export function sopWord(sop: Sop, notes: boolean, figure?: Figure) {
  const body = [
    paragraph('标准操作流程   /   SOP     ·     ' + sop.steps.length + ' 个步骤', 20, blue, true, 150),
    paragraph(sop.title.trim() || '标准操作流程', 38, ink, true, 200),
    sop.purpose.trim() && paragraph(sop.purpose.trim(), 22, muted, false, 180),
    paragraph('起点　' + sop.start), paragraph('终点　' + sop.end, 21, ink, false, 290),
    table(sop, notes), paragraph('', 6, ink, false, 0),
    sop.warnings.length ? paragraph('待核对', 23, 'A74214', true) : '',
    ...sop.warnings.map(text => paragraph('•  ' + text, 20, muted)),
    figure ? drawing(figure) : '',
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="970" w:right="880" w:bottom="970" w:left="880" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr>',
  ].join('')
  const files: Record<string, string | Uint8Array> = {
    'word/document.xml': '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' +
      relNamespace + '" xmlns:a="' + drawNamespace + '"><w:body>' + body + '</w:body></w:document>',
  }
  if (figure) {
    files['word/media/diagram.png'] = figure.bytes
    files['word/_rels/document.xml.rels'] = relationships([['image', 'media/diagram.png']])
  }
  return officeFile('word/document.xml', 'wordprocessingml.document', files)
}
