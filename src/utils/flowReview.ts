import { flowchartStructure, type FlowchartEdge } from './editFlowchartNode'
import { createRun } from './flowRun'
import { inspectRoutes } from './inspectRoutes'

type Graph = ReturnType<typeof flowchartStructure>

export interface FlowIssue {
  id: string
  message: string
  connect?: boolean
  condition?: { edge: FlowchartEdge; label: string }
}

// Only flag explicit resubmission actions. A rejection, a question about
// resubmission, or "无需重新提交" may legitimately end the flow.
export function isResubmission(name: string) {
  const label = name.replace(/\s+/g, '')
  return /^(?:请|员工|申请人|用户|报销人|修改(?:后|并)?|补充材料后|补充后){0,2}(?:重新提交|再次提交|重新送审|再次送审|重新申报|重提)(?:报销单|报销申请|申请|材料|表单|单据|审批)?[。！!]*$/.test(label)
}

export function reviewFlow(source: string | Graph, rendered: ReadonlySet<string>, edgeCount: number): FlowIssue[] {
  const { labels, edges, partial, decisions } = typeof source === 'string' ? flowchartStructure(source) : source
  const issues: FlowIssue[] = []
  if (partial || !labels.size || labels.size !== rendered.size || edges.length !== edgeCount ||
      Array.from(labels.keys()).some(id => !rendered.has(id))) {
    return [{ id: '', message: '有部分图形无法识别，请手动检查连线。' }]
  }
  const neighbors = new Map<string, Set<string>>()
  const conditions = new Map<string, { to: string; label: string; edge?: FlowchartEdge }[]>()
  const pairs = new Map<string, number>()
  for (const id of labels.keys()) {
    neighbors.set(id, new Set())
    conditions.set(id, [])
  }
  for (const { from, to, label, arrow, grouped } of edges) {
    neighbors.get(from)!.add(to)
    neighbors.get(to)!.add(from)
    // Keep the same source occurrence as the editor, including parallel links.
    const key = from + '\0' + to
    const occurrence = pairs.get(key) ?? 0
    pairs.set(key, occurrence + 1)
    const edge = grouped ? undefined : { fromNodeId: from, toNodeId: to, occurrence }
    conditions.get(from)!.push({ to, label: label.trim(), edge })
    if (arrow.startsWith('<')) conditions.get(to)!.push({ to: from, label: label.trim(), edge })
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
    } else if (outgoing.length > 1) {
      const seen = new Set<string>()
      for (const { to, label, edge } of outgoing) {
        if (!label || (decisions.has(id) && seen.has(label))) {
          const count = edge && pairs.get(edge.fromNodeId + '\0' + edge.toNodeId)
          const ordinal = count && count > 1 ? '（第 ' + ((edge?.occurrence ?? 0) + 1) + ' 条）' : ''
          const message = '「' + name + '」→「' + labels.get(to) + '」' + ordinal +
            (label ? '的分支条件「' + label + '」重复' : '未标注条件')
          issues.push({ id, message, condition: edge && { edge, label } })
        }
        seen.add(label)
      }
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
  const { unreachable, traps } = inspectRoutes(createRun({ labels, edges, decisions, partial }))
  for (const id of unreachable) {
    issues.push({ id, message: '无法从起点沿箭头到达「' + labels.get(id) + '」，请核对连接方向' })
  }
  for (const group of traps) {
    const id = group[0]
    const names = group.slice(0, 3).map(key => '「' + labels.get(key) + '」').join('、')
    const rest = group.length > 3 ? '等 ' + group.length + ' 个步骤' : ''
    issues.push({ id, message: names + rest + '形成的循环没有出口，请确认是否需要结束分支' })
  }
  return issues
}

interface BranchTarget { id: string; name: string; condition: string }

function branchTarget(labels: Graph['labels'], { to, label }: Graph['edges'][number]): BranchTarget {
  return { id: to, name: labels.get(to) || to, condition: label.trim() }
}

export interface BranchPath {
  from: string
  name: string
  condition: string
  steps: { id: string; name: string }[]
  continues: boolean
  via?: BranchTarget
}

export interface DecisionShortcut {
  label: '通过' | '驳回'
  target?: BranchTarget
}

export const outcomes = {
  通过: /^(?:是|yes|approved|(?:审批|审核|复核)?(?:通过|同意|批准))$/i,
  驳回: /^(?:否|no|rejected|(?:审批|审核|复核)?(?:驳回|拒绝|退回|[不未](?:通过|批准|同意)))$/i,
}

// Never suggest adding the same outcome twice. Do not choose between
// parallel or grouped targets on the user's behalf.
export function decisionTools({ labels, edges, partial }: Graph, id: string) {
  const outgoing = edges.filter(edge => edge.from === id)
  const shortcuts: DecisionShortcut[] = []
  for (const label of ['通过', '驳回'] as const) {
    const matches = outgoing.filter(edge => outcomes[label].test(edge.label.trim()))
    if (!matches.length) {
      shortcuts.push({ label })
      continue
    }
    const { to, arrow, grouped } = matches[0]
    if (!partial && matches.length === 1 && !grouped && to !== id && !arrow.startsWith('<') && arrow.endsWith('>')) {
      shortcuts.push({ label, target: branchTarget(labels, matches[0]) })
    }
  }
  return { pair: !outgoing.length && !partial, shortcuts }
}

// Follow actual arrows up to the next decision or merge. Bound each walk
// individually, even for a cycle with no terminal node.
export function branchPaths({ partial, labels, edges, decisions }: Graph) {
  const paths: BranchPath[] = []
  if (partial || edges.some(({ arrow }) => arrow.startsWith('<') || !arrow.endsWith('>'))) return paths
  const incoming = new Map<string, number>()
  const outgoing = new Map<string, Graph['edges']>()
  for (const edge of edges) {
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1)
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, [])
    outgoing.get(edge.from)!.push(edge)
  }
  for (const [from, branches] of outgoing) {
    if (branches.length < 2) continue
    for (const { label, to } of branches) {
      const steps: BranchPath['steps'] = []
      const seen = new Set([from])
      let id = to
      let continues = false, via: BranchTarget | undefined
      while (true) {
        steps.push({ id, name: labels.get(id) || id })
        const next = outgoing.get(id)
        if (!next?.length || seen.has(id) || decisions.has(id) || incoming.get(id) !== 1 || next.length > 1) break
        if (steps.length >= 8 || next[0].label.trim()) {
          // Show the condition without treating a conditional step as guaranteed.
          if (steps.length < 8) via = branchTarget(labels, next[0])
          continues = true
          break
        }
        seen.add(id)
        id = next[0].to
      }
      paths.push({ from, name: labels.get(from) || from, condition: label.trim(), steps, continues, via })
    }
  }
  return paths
}

// Follow only a single incoming route. Never guess across a merge or a loop.
export function suggestedReview(graph: Graph, id: string) {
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
  { edges }: Graph,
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
