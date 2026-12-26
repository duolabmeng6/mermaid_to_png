import player from '../viewer/player.js?raw'
import viewer from '../viewer/diagram.html?raw'
import type { OfficeDiagram } from './officeDiagram'
import { toBase64 } from './base64'

// The offline viewer receives an explicit allow-list. No storage snapshot,
// credentials, document IDs, chat, external links or paths from rehearsals.
export function shareHtml(diagram: OfficeDiagram, title: string, notes: boolean, payload = '', preview = false) {
  const { svg, nodes, edges, starts, kind, width, height } = diagram
  const data = JSON.stringify({
    title, svg, width, height, kind, starts,
    nodes: nodes.map(({ label, x, y, width, height, annotation }) => ({
      label, x, y, width, height, note: notes && annotation?.note || undefined,
    })),
    edges: edges.map(({ from, to, label }) => ({ from, to, label })),
  }).replaceAll('<', '\\u003c')
  const nonce = toBase64(crypto.getRandomValues(new Uint8Array(16)))
  if (payload && !/^[A-Za-z0-9+/]+=*$/.test(payload)) throw new Error('无法包含可编辑源码。')
  // The parent runs the trusted module for the sandboxed preview. Only
  // stand-alone files contain a script, authorized by their own random nonce.
  const script = preview ? '' : '<script nonce="' + nonce + '">\n"use strict";\n' +
    player.replace('export function mountViewer', 'function mountViewer') + '\nmountViewer(document)\n</script>'
  return viewer.replaceAll('VIEWER_NONCE', nonce).replace('<!--PLAYER-->', () => script)
    .replace('<!--EDITABLE-->', payload ? '<meta name="mermaid-studio-document" content="' + payload + '">' : '')
    .replace('/*DIAGRAM*/', () => data)
}
