import { strToU8, zipSync } from 'fflate'

export const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
export const relNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export const drawNamespace = 'http://schemas.openxmlformats.org/drawingml/2006/main'

export function xmlText(text: string) {
  return text.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

export function relationships(items: [string, string][]) {
  return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    items.map(([kind, path], i) => '<Relationship Id="rId' + (i+1) + '" Type="' + relNamespace + '/' + kind + '" Target="' + path + '"/>').join('') +
    '</Relationships>'
}

export function officeFile(main: string, kind: 'wordprocessingml.document' | 'presentationml.presentation',
  files: Record<string, string | Uint8Array>, extraTypes: Record<string, string> = {}) {
  const prefix = 'application/vnd.openxmlformats-officedocument.'
  const types = { [main]: kind + '.main', ...extraTypes }
  const archive = {
    '_rels/.rels': relationships([['officeDocument', main]]),
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
      Object.entries(types).map(([part, type]) => '<Override PartName="/' + part + '" ContentType="' + prefix + type + '+xml"/>').join('') + '</Types>',
    ...files,
  }
  const bytes = zipSync(Object.fromEntries(Object.entries(archive).map(([name, data]) =>
    [name, typeof data === 'string' ? strToU8(xmlHeader + data) : data])), { level: 4 })
  return new Blob([bytes.slice()], { type: prefix + kind })
}
