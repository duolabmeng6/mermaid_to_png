import { deleteFlowchartNodes, flowchartStructure, isEditableFlowchartNodeId, isFlowchartSource } from './editFlowchartNode'

const condition = /^(?:通过|未通过|不通过|驳回|退回|同意|不同意|拒绝|批准|是|否|成功|失败|重新提交|重提|重试|yes|no|approved|rejected|resubmit|retry)$/i

export function inspectScreenshotFlow(source: string) {
  if (!isFlowchartSource(source)) return
  const { labels, edges, decisions, partial } = flowchartStructure(source)
  if (partial || !labels.size) return
  const candidates = new Map([...labels].filter(([id, text]) =>
    condition.test(text.trim()) && !decisions.has(id) && isEditableFlowchartNodeId(id)))
  const incoming = new Map<string, typeof edges[number] | null>()
  const outgoing = new Map<string, typeof edges[number] | null>()
  const routes = new Set<string>()
  const key = (from: string, to: string) => from + ':' + to
  for (const edge of edges) {
    incoming.set(edge.to, incoming.has(edge.to) ? null : edge)
    outgoing.set(edge.from, outgoing.has(edge.from) ? null : edge)
    routes.add(key(edge.from, edge.to))
  }

  // Only offer unambiguous substitutions. Don't reinterpret styling tied to
  // edge indices, or move edges out of a subgraph.
  const unique = new Map<string, { id: string; label: string; from: string; to: string } | null>()
  if (!/(?:^|;)\s*(?:subgraph|linkStyle)\b/m.test(source)) for (const [id, text] of candidates) {
    const before = incoming.get(id), after = outgoing.get(id)
    if (!before || !after || before.grouped || after.grouped || before.label || after.label ||
        before.arrow !== '-->' || after.arrow !== '-->') continue
    const { from } = before, { to } = after
    const route = key(from, to)
    if (from === to || candidates.has(from) || candidates.has(to) || routes.has(route) ||
        !isEditableFlowchartNodeId(from) || !isEditableFlowchartNodeId(to)) continue
    unique.set(route, unique.has(route) ? null : { id, label: text.trim(), from, to })
  }
  const options = [...unique.values()].filter(item => item !== null)
  function correct(ids: string[]) {
    const selected = new Set(ids)
    const changes = options.filter(option => selected.has(option.id))
    if (!changes.length || changes.length !== selected.size) return null
    const base = deleteFlowchartNodes(source, ids)
    if (!base) return null
    // The only interpolated text is an allow-listed word and verified node IDs.
    const result = [base, ...changes.map(({ from, label, to }) => from + ' -->|"' + label + '"| ' + to)].join('\n')
    const next = flowchartStructure(result)
    if (next.partial || next.labels.size !== labels.size - changes.length ||
        next.edges.length !== edges.length - changes.length) return null
    for (const [id, label] of labels) if (!selected.has(id) && next.labels.get(id) !== label) return null
    return result
  }
  return {
    steps: labels.size, connections: edges.length, options, correct,
    conditions: [...new Set(edges.map(edge => edge.label).filter(Boolean))],
  }
}
