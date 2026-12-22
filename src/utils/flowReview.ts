import { flowchartStructure } from './editFlowchartNode'

export interface FlowIssue {
  id: string
  message: string
  connect?: boolean
}

// Only flag explicit resubmission actions. A rejection, a question about
// resubmission, or "无需重新提交" may legitimately end the flow.
export function isResubmission(name: string) {
  const label = name.replace(/\s+/g, '')
  return /^(?:请|员工|申请人|用户|报销人|修改(?:后|并)?|补充材料后|补充后){0,2}(?:重新提交|再次提交|重新送审|再次送审|重新申报|重提)(?:报销单|报销申请|申请|材料|表单|单据|审批)?[。！!]*$/.test(label)
}

export function reviewFlow(source: string, rendered: ReadonlySet<string>, edgeCount: number): FlowIssue[] {
  const { labels, edges, partial, decisions } = flowchartStructure(source)
  const issues: FlowIssue[] = []
  if (partial || !labels.size || labels.size !== rendered.size || edges.length !== edgeCount ||
      Array.from(labels.keys()).some(id => !rendered.has(id))) {
    return [{ id: '', message: '有部分图形无法识别，请手动检查连线。' }]
  }
  const neighbors = new Map<string, Set<string>>()
  const conditions = new Map<string, string[]>()
  for (const id of labels.keys()) {
    neighbors.set(id, new Set())
    conditions.set(id, [])
  }
  for (const { from, to, label, arrow } of edges) {
    neighbors.get(from)!.add(to)
    neighbors.get(to)!.add(from)
    conditions.get(from)!.push(label.trim())
    if (arrow.startsWith('<')) conditions.get(to)!.push(label.trim())
  }

  // A group can be internally connected but still detached from the main diagram.
  const visited = new Set<string>()
  const groups: string[][] = []
  for (const [id, name] of labels) {
    const links = neighbors.get(id)!
    const outgoing = conditions.get(id)!
    if (labels.size > 1 && !links.size) {
      issues.push({ id, message: '「' + name + '」还没有连接其他步骤' })
      continue
    }
    if (outgoing.length < 2 && decisions.has(id)) {
      issues.push({ id, message: '「' + name + '」是否还需要另一条分支？' })
    } else if (outgoing.length > 1 && outgoing.includes('')) {
      issues.push({ id, message: '「' + name + '」有分支未标注条件' })
    } else if (decisions.has(id) && new Set(outgoing).size < outgoing.length) {
      issues.push({ id, message: '「' + name + '」有重复的分支条件，请核对' })
    } else if (!outgoing.length && isResubmission(name)) {
      issues.push({ id, message: '「' + name + '」还没有后续步骤，是否需要连回审批？', connect: true })
    }
    if (visited.has(id) || !links.size) continue
    const group = [id]
    visited.add(id)
    for (const current of group) {
      for (const adjacent of neighbors.get(current)!) {
        if (visited.has(adjacent)) continue
        visited.add(adjacent)
        group.push(adjacent)
      }
    }
    groups.push(group)
  }
  groups.sort((a, b) => b.length - a.length)
  for (const group of groups.slice(1)) {
    issues.push({ id: group[0], message: '「' + labels.get(group[0]) + '」所在的 ' + group.length + ' 个步骤与主流程分开，请确认' })
  }
  return issues
}

// Follow only a single incoming route. Never guess across a merge or a loop.
export function suggestedReview(graph: ReturnType<typeof flowchartStructure>, id: string) {
  const { labels, edges, partial } = graph
  if (partial || !isResubmission(labels.get(id) ?? '')) return
  const previous = new Map<string, string | null>()
  for (const { from, to, arrow } of edges) {
    if (from === id) return
    const directed = arrow.endsWith('>') && !arrow.startsWith('<')
    previous.set(to, directed && !previous.has(to) ? from : null)
  }
  const visited = new Set([id])
  let candidate = previous.get(id)
  while (candidate && !visited.has(candidate)) {
    visited.add(candidate)
    const label = labels.get(candidate) ?? ''
    if (/(审批|审核|复核|审查|核准|审签)$/.test(label.trim())) {
      if (Array.from(labels.values()).filter(value => value.trim() === label.trim()).length === 1) return candidate
      return
    }
    candidate = previous.get(candidate)
  }
}

export function connectionChoices(
  origin: string,
  nodes: readonly { id: string; label: string }[],
  { edges }: ReturnType<typeof flowchartStructure>,
) {
  const exclude = new Set([origin])
  const previous = new Map<string, string>()
  for (const { from, to } of edges) {
    if (from === origin) exclude.add(to)
    if (!previous.has(to)) previous.set(to, from)
  }
  const names = new Map(nodes.map(n => [n.id, n.label || n.id]))
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const name of names.values()) {
    if (seen.has(name)) repeated.add(name)
    seen.add(name)
  }
  return nodes.filter(n => !exclude.has(n.id)).map(({ id }) => {
    const name = names.get(id)!
    const parent = names.get(previous.get(id) ?? '')
    const hint = repeated.has(name) ? [parent && '上一步 ' + parent, id].filter(Boolean).join(' · ') : ''
    return { value: id, label: name, hint, search: (name + ' ' + id).toLocaleLowerCase() }
  })
}
