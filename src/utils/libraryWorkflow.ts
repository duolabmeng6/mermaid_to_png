import { validSopDraft } from './sopDraft'
import { extractMermaidBlocks } from './extractMermaidBlocks'
import { validLink, resolveDiagram, type DiagramRef } from './documentLinks'
import { validScenario, type FlowScenario } from './flowScenario'
import type { DocumentLibrary, WorkDocument } from './workDocuments'

export const entries = (library: DocumentLibrary) => [...library.documents, ...library.trash ?? []]

export function workflowDescription(links: number, scenarios: number, short = false, join = '、') {
  return [links && links + (short ? ' 个关联' : ' 个子流程关联'),
    scenarios && scenarios + (short ? ' 条情景' : ' 条演练情景')].filter(Boolean).join(join)
}

export function workflowSummary(library: DocumentLibrary, withTrash: boolean) {
  const docs = withTrash ? entries(library) : library.documents
  const included = new Set(docs.map(doc => doc.id))
  let links = 0, scenarios = 0, drafts = 0, excluded = 0
  for (const doc of docs) {
    drafts += doc.sopDrafts?.length ?? 0
    scenarios += doc.scenarios?.length ?? 0
    for (const link of doc.links ?? []) {
      if (included.has(link.target)) links++
      else excluded++
    }
  }
  return { links, scenarios, drafts, excluded }
}

// Rebuild every nested value, including the previous route. Neither the local
// library nor a downloaded archive can be trusted to contain just these fields.
const page = ({ index, count, title, signature }: DiagramRef) => ({ index, count, title, signature })
const recording = ({ start, path, completed }: Pick<FlowScenario, 'start'|'path'|'completed'>) => ({ start, path, completed })

export function readWorkflow(source: DocumentLibrary, snapshot: DocumentLibrary, workflows: boolean, drafts: boolean) {
  const original = new Map(entries(source).map(d => [d.id, d]))
  const selected = entries(snapshot)
  const targets = new Set(selected.map(d => d.id))
  for (const doc of selected) {
    const { links, scenarios, sopDrafts } = original.get(doc.id)!
    if (drafts && sopDrafts !== undefined) {
      if (!Array.isArray(sopDrafts) || !sopDrafts.every(validSopDraft)) throw new Error('SOP 草稿无效')
      if (sopDrafts.length) doc.sopDrafts = sopDrafts.map(({ id, diagram, title, purpose, rows }) => ({
        id, diagram: page(diagram), title, purpose,
        rows: rows.map(({ nodeId, label, owner, description }) => ({ nodeId, label, owner, description })),
      }))
    }
    if (!workflows) continue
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

// Diff the committed library, since a duplicate may still add local workflow data.
export function mergeNotice(before: DocumentLibrary, after: DocumentLibrary) {
  const documents = after.documents.length - before.documents.length
  const trash = (after.trash?.length ?? 0) - (before.trash?.length ?? 0)
  const old = workflowSummary(before, true), next = workflowSummary(after, true)
  const drafts = next.drafts - old.drafts
  const changes = [
    documents > 0 && documents + ' 份文档',
    workflowDescription(next.links - old.links, next.scenarios - old.scenarios),
    drafts > 0 && drafts + ' 份 SOP 草稿',
    trash > 0 && '回收站文档 ' + trash + ' 份',
  ].filter(Boolean)
  return changes.length ? '已新增 ' + changes.join('、') : '已保留本地版本，未新增记录'
}

// Imported ids never become local ids. The first local value wins on a shared anchor.
function additions<T extends { id: string }>(local: T[] = [], incoming: T[] = [], key: (item: T) => string | number) {
  const used = new Set(local.map(key))
  const added = incoming.flatMap(item => {
    const k = key(item)
    if (used.has(k)) return []
    used.add(k)
    return { ...item, id: crypto.randomUUID() }
  })
  return added.length ? local.concat(added) : undefined
}

export function mergeWorkflow(doc: WorkDocument, from: WorkDocument, ids: Map<string,string>) {
  if (!from.links?.length && !from.scenarios?.length && !from.sopDrafts?.length) return doc
  const linked = from.links?.flatMap(item => {
    const target = ids.get(item.target)
    return target ? { ...item, target } : []
  })
  const links = additions(doc.links, linked, l => JSON.stringify([l.diagram.index, l.key]))
  const scenarios = additions(doc.scenarios, from.scenarios, s => JSON.stringify([s.diagram, s.name]))
  const blocks = from.sopDrafts?.length ? extractMermaidBlocks(doc.code) : []
  const sopDrafts = from.sopDrafts?.length && additions(doc.sopDrafts, from.sopDrafts, d => {
    const index = resolveDiagram(blocks, d.diagram)
    return index < 0 ? JSON.stringify(page(d.diagram)) : index
  })
  if (!links && !scenarios && !sopDrafts) return doc
  return { ...doc, ...(links && { links }), ...(scenarios && { scenarios }), ...(sopDrafts && { sopDrafts }) }
}
