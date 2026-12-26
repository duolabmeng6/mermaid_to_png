import { traceRun, type FlowRun } from './flowRun'

export interface FlowScenario {
  id: string
  name: string
  diagram: number
  start: string
  path: string[]
}

export function validScenario(item: FlowScenario) {
  return !!item && typeof item.id === 'string' && !!item.id &&
    typeof item.name === 'string' && !!item.name.trim() && item.name.length <= 60 &&
    Number.isSafeInteger(item.diagram) && item.diagram >= 0 && typeof item.start === 'string' &&
    Array.isArray(item.path) && item.path.length > 0 && item.path.every(key => typeof key === 'string')
}

// Do not keep positional edge indices across revisions. A new edge inserted
// above a decision must not silently change which outcome a recording takes.
const identities = new WeakMap<FlowRun, { keys: string[]; indices: Map<string, number> }>()
function identify(run: FlowRun) {
  const cached = identities.get(run)
  if (cached) return cached
  const counts = new Map<string, number>()
  const keys = run.edges.map(({ from, to, label }) => {
    const pair = JSON.stringify([from, to, label.trim()])
    const n = counts.get(pair) ?? 0
    counts.set(pair, n + 1)
    return pair + ':' + n
  })
  const value = { keys, indices: new Map(keys.map((key, i) => [key, i])) }
  identities.set(run, value)
  return value
}
export function recordScenario(run: FlowRun, start: string, route: number[], diagram: number, name: string): FlowScenario {
  const { keys } = identify(run)
  return { id: crypto.randomUUID(), name: name.trim(), diagram, start, path: route.map(i => keys[i]) }
}
export function replayScenario(run: FlowRun, item: FlowScenario) {
  const { indices } = identify(run)
  const path = item.path.map(key => indices.get(key) ?? -1)
  return run.starts.includes(item.start) && traceRun(run, item.start, path) ? path : null
}

export function coverage(run: FlowRun, routes: number[][]) {
  const taken = new Set(routes.flat())
  const branches = run.edges.flatMap(({ from }, i) => run.outgoing.get(from)!.length > 1 ? [i] : [])
  return { total: branches.length, missed: branches.filter(i => !taken.has(i)) }
}

// Follow the shortest path to the chosen outcome, even in a cyclic diagram.
export function routeToBranch(run: FlowRun, start: string, choice: number) {
  const from = run.edges[choice]?.from
  if (!from || !run.labels.has(start)) return null
  const previous = new Map<string, number>([[start, -1]])
  for (const id of previous.keys()) {
    if (id === from) break
    for (const i of run.outgoing.get(id)!) {
      const to = run.edges[i].to
      if (!previous.has(to)) previous.set(to, i)
    }
  }
  if (!previous.has(from)) return null
  const path = [choice]
  for (let id = from; id !== start;) {
    const i = previous.get(id)!
    path.push(i)
    id = run.edges[i].from
  }
  return path.reverse()
}
