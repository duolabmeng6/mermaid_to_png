import { flowDocumentTitle } from './workDocuments'
import { encodeLabel } from './mermaidLabel'
import type { DiagramExample } from '../types/diagram'

export interface FlowColumns { from: number; to: number; condition: number }
interface FlowTable { rows: string[][]; width: number; header: boolean; suggested: FlowColumns; named: boolean }
export const maxTableLength = 128 * 1024
const fromNames = /^(?:(?:当前|流程|审批)?(?:步骤|节点|环节)(?:名称)?|本步|本环节|起点|来源(?:节点)?|开始步骤|上一步|源节点|from|source|step|start)$/i
const toNames = /^(?:目标(?:节点|步骤)?|下一步(?:骤)?|下一个?节点|下步|终点|去向|(?:后续|下个|下一个|下一|流向|目标)(?:环节|步骤|节点)|流向|to|target|next(?:step)?|destination)$/i
const conditionNames = /^(?:条件|判断条件|流转条件|分支(?:条件)?|结果|审批结果|连线(?:文字|标签)?|路径|标签|condition|branch|label|outcome)$/i

const serialName = /^(?:序号|序列号|编号|行号|序数|No\.?|Index|#)$/i
const explanation = /^(?:(?:填表|使用|操作|填写|导入|模板)?说明|工作表仅作样例|请切换至|instructions?\b|readme\b)/i
export function headerName(cell: string) {
  return cell.replace(/^[*_]+|[*_]+$/g, '').replace(/\s+/g, '')
}

// Excel/Sheets enclose cells with embedded line breaks, separators or quotes
// in double quotes. Scan once and keep trailing empty cells (terminal steps).
function records(raw: string, sep: string) {
  const rows: string[][] = []
  let row: string[] = [], value = '', quoted = false, ended = false
  for (let i = 0; i <= raw.length; i++) {
    const ch = raw[i] ?? '\n'
    if (quoted) {
      if (ch !== '"') value += ch
      else if (raw[i + 1] === '"') { value += '"'; i++ }
      else { quoted = false; ended = true }
    } else if (ch === sep || ch === '\n') {
      row.push(value.trim())
      if (row.length > 64) throw new Error('列数超过 64 列，请只复制流程相关的列。')
      value = ''
      ended = false
      if (ch === '\n') {
        if (row.some(Boolean)) rows.push(row)
        row = []
      }
    } else if (ended) {
      if (!/\s/.test(ch)) throw new Error('引号后出现意外内容，请检查分隔符或双引号。')
    } else if (ch === '"' && !value) quoted = true
    else value += ch
  }
  if (quoted) throw new Error('表格中有未闭合的双引号，请检查引号是否成对。')
  return rows
}

function markdownRows(raw: string) {
  return raw.split('\n').filter(line => line.trim()).map(line => {
    const row = line.trim().replace(/^\||(?<!\\)\|$/g, '')
    return row.split(/(?<!\\)\|/).map(cell => cell.replaceAll('\\|', '|').trim())
  })
}

export function tableHeaders(row: string[]) {
  const headers = row.map(headerName)
  const start = headers.findIndex(h => fromNames.test(h))
  const end = headers.findIndex(h => toNames.test(h))
  const label = headers.findIndex(h => conditionNames.test(h))
  const named = start >= 0 && end >= 0
  return { headers, start, end, label, named }
}

export function readFlowTable(input: string): FlowTable {
  if (input.length > maxTableLength) throw new Error('表格过大，请只复制流程相关的行和列。')
  const raw = input.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '')
  const first = raw.split('\n', 1)[0]
  const outside = first.replace(/"(?:[^"]|"")*"/g, '')
  const sep = outside.includes('\t') ? '\t' : /^\s*\|/.test(outside) ? '|'
    : [',', '，', ';', '|'].map(char => ({ char, count: outside.split(char).length - 1 }))
      .filter(item => item.count > 0).sort((a,b) => b.count - a.count)[0]?.char
  if (!sep) throw new Error('需要两列或以上。请从表格中复制「步骤」和「下一步」，可附加「条件」列。')
  const rows = sep === '|' ? markdownRows(raw) : records(raw, sep)
  const markdown = sep === '|' && rows[1]?.every(cell => /^:?-{2,}:?$/.test(cell))
  if (markdown) rows.splice(1, 1)
  if (!rows[0]) throw new Error('表格内容为空。')
  if (rows.length > 501) throw new Error('请将表格拆成不超过 500 行的片段。')
  const width = Math.max(...rows.map(row => row.length))
  if (width < 2 || width > 64) throw new Error('请选择 2 至 64 列。')
  const { headers, start, end, label, named } = tableHeaders(rows[0])
  const header = !!markdown || named || headers.some(h => serialName.test(h)) || label >= 0 && (start >= 0 || end >= 0)
  const from = start >= 0 && header ? start : end === 0 && header ? 1 : 0
  const to = end >= 0 && header ? end : from === 1 ? 0 : 1
  const condition = header ? label : width === 3 ? 2 : -1
  return { rows, header, width, named, suggested: { from, to, condition } }
}

export function columnWarning(table: FlowTable, header = table.header, columns = table.suggested, sheet = '') {
  if (!table.named && (explanation.test(sheet) || explanation.test(table.rows[0][0]))) {
    return '这看起来是说明页，请选择含有步骤和去向的工作表。'
  }
  const rows = table.rows.slice(Number(header))
  for (const index of [columns.from, columns.to]) {
    const name = headerName(table.rows[0][index] ?? '')
    if (header && (fromNames.test(name) || toNames.test(name))) continue
    const sequential = rows.length > 1 && rows.every((r, i) =>
      /^\d+$/.test(r[index] ?? '') && Number(r[index]) === Number(rows[0][index]) + i)
    if (serialName.test(name) || sequential) {
      return '第 ' + (index + 1) + ' 列像是序号，请检查步骤和下一步的对应列。'
    }
  }
  return ''
}

function escapeCell(value: string) {
  return encodeLabel(value).replaceAll('|', '#124;').replaceAll('%', '#37;').replaceAll('\x60', '#96;')
}

export function tableFlow(table: FlowTable, header = table.header, columns = table.suggested) {
  const { from, to, condition } = columns
  const used = [from, to, ...(condition >= 0 ? [condition] : [])]
  if (new Set(used).size !== used.length || used.some(i => i < 0 || i >= table.width)) {
    throw new Error('「步骤」「下一步」「条件」需要选择不同的列。')
  }
  const nodes = new Map<string, { id: string; branches: number }>()
  const edges: string[] = []
  const seen = new Set<string>()
  function node(label: string) {
    if (!nodes.has(label)) nodes.set(label, { id: 'N' + (nodes.size + 1), branches: 0 })
    return nodes.get(label)!
  }
  let duplicates = 0
  if (table.rows.length - Number(header) > 500) throw new Error('请将表格拆成不超过 500 行的片段。')
  for (const [i, row] of table.rows.entries()) {
    if (i === 0 && header) continue
    const step = row[from], next = row[to], test = row[condition]
    if (!step) throw new Error('第 ' + (i + 1) + ' 行缺少步骤名称，请补全或调整对应列。')
    const a = node(step)
    if (!next) {
      if (test) throw new Error('第 ' + (i + 1) + ' 行有条件但缺少下一步，请补全去向。')
      continue
    }
    const b = node(next)
    const edge = '  ' + a.id + ' -->' + (test ? '|"' + escapeCell(test) + '"|' : '') + ' ' + b.id
    if (seen.has(edge)) { duplicates++; continue }
    a.branches++
    seen.add(edge)
    edges.push(edge)
  }
  if (!edges.length) throw new Error('请至少提供一行包含「步骤」和「下一步」的数据。')
  const definitions = Array.from(nodes, ([text, { id, branches }]) =>
    '  ' + id + (branches > 1 ? '{"' : '["') + escapeCell(text) + (branches > 1 ? '"}' : '"]'))
  const code = ['flowchart TD', ...definitions, ...edges].join('\n')
  if (code.length > 50_000) throw new Error('图表过大，请缩短步骤文字或分批导入。')
  return { code, steps: nodes, nodes: nodes.size, edges: edges.length, duplicates, first: nodes.keys().next().value! }
}

// Don't reinterpret arbitrary prose, a code block, or a tab-indented outline.
export function plainTable(input: string): DiagramExample | undefined {
  if (!/[\t,，;|]/.test(input.split(/\r?\n/, 1)[0])) return
  try {
    const table = readFlowTable(input)
    if (columnWarning(table)) return
    if (!table.named && !(input.includes('\t') && table.width <= 3 && table.rows.length >= 2
      && table.rows.every(row => row.length >= 2 && row[0]))) return
    const { first, code } = tableFlow(table)
    return { id: 'plain-table', name: flowDocumentTitle(first), code }
  } catch { return }
}
