import { validLink, type DiagramRef, type DocumentLink } from './documentLinks'
import { validScenario, type FlowScenario } from './flowScenario'
import type { DocumentLibrary, WorkDocument } from './workDocuments'

export const entries = (library: DocumentLibrary) => [...library.documents, ...library.trash ?? []]

export function workflowSummary(library: DocumentLibrary, withTrash: boolean) {
  const docs = withTrash ? entries(library) : library.documents
  const included = new Set(docs.map(doc => doc.id))
  let links = 0, scenarios = 0, excluded = 0
  for (const doc of docs) {
    scenarios += doc.scenarios?.length ?? 0
    for (const link of doc.links ?? []) {
      if (included.has(link.target)) links++
      else excluded++
    }
  }
  return { links, scenarios, excluded }
}

// Rebuild every nested value, including the previous route. Neither the local
// library nor a downloaded archive can be trusted to contain just these fields.
const page = ({ index, count, title, signature }: DiagramRef) => ({ index, count, title, signature })
const recording = ({ start, path, completed }: Pick<FlowScenario, 'start'|'path'|'completed'>) => ({ start, path, completed })

export function readWorkflow(source: DocumentLibrary, snapshot: DocumentLibrary) {
  const original = new Map(entries(source).map(d => [d.id, d]))
  const selected = entries(snapshot)
  const targets = new Set(selected.map(d => d.id))
  for (const doc of selected) {
    const { links, scenarios } = original.get(doc.id)!
    if (links !== undefined) {
      if (!Array.isArray(links) || !links.every(validLink)) throw new Error('子流程关联无效')
      const safe = links.filter(l => targets.has(l.target)).map(({ id, diagram, key, label, target, page: to }) =>
        ({ id, diagram: page(diagram), key, label, target, page: page(to) }))
      if (safe.length) doc.links = safe
    }
    if (scenarios !== undefined) {
      if (!Array.isArray(scenarios) || !scenarios.every(validScenario)) throw new Error('演练情景无效')
      if (scenarios.length) doc.scenarios = scenarios.map(s => ({
        id: s.id, name: s.name, diagram: s.diagram, ...recording(s),
        ...(s.previous && { previous: recording(s.previous) }),
      }))
    }
  }
  return snapshot
}

// Keep local choices on the same anchor or named scenario. Merging a second
// time must not add copies or alter an already configured document.
export function mergeWorkflow(doc: WorkDocument, from: WorkDocument, ids: Map<string,string>) {
  if (!from.links?.length && !from.scenarios?.length) return doc
  const anchor = (l: DocumentLink) => JSON.stringify([l.diagram.index, l.key])
  const title = (s: FlowScenario) => JSON.stringify([s.diagram, s.name])
  const anchors = new Set(doc.links?.map(anchor))
  const names = new Set(doc.scenarios?.map(title))
  const links: DocumentLink[] = []
  const scenarios: FlowScenario[] = []
  for (const link of from.links ?? []) {
    const target = ids.get(link.target)
    if (!target || anchors.has(anchor(link))) continue
    anchors.add(anchor(link))
    links.push({ ...link, id: crypto.randomUUID(), target })
  }
  for (const item of from.scenarios ?? []) {
    if (names.has(title(item))) continue
    names.add(title(item))
    scenarios.push({ ...item, id: crypto.randomUUID() })
  }
  if (!links.length && !scenarios.length) return doc
  return { ...doc,
    ...(links.length && { links: [...doc.links ?? [], ...links] }),
    ...(scenarios.length && { scenarios: [...doc.scenarios ?? [], ...scenarios] }),
  }
}
