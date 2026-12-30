import { resolveDiagram, validRef, type DiagramRef } from './documentLinks'
import type { MermaidBlock } from './extractMermaidBlocks'
import type { Sop, SopStep } from './flowSop'

export interface SopDraft {
  id: string
  diagram: DiagramRef
  title?: string
  purpose: string
  rows: Pick<SopStep, 'nodeId' | 'label' | 'owner' | 'description'>[]
}

export function fitsSopRow(row: SopDraft['rows'][number]) {
  return typeof row.owner === 'string' && row.owner.length <= 80 &&
    typeof row.description === 'string' && row.description.length <= 2000
}

export function validSopDraft(draft: SopDraft) {
  return !!draft && typeof draft.id === 'string' && !!draft.id && validRef(draft.diagram) &&
    (draft.title === undefined || (typeof draft.title === 'string' && draft.title.length <= 120)) &&
    typeof draft.purpose === 'string' && draft.purpose.length <= 1500 &&
    Array.isArray(draft.rows) && draft.rows.every(row => row && typeof row.nodeId === 'string' &&
      typeof row.label === 'string' && fitsSopRow(row))
}

export function draftForDiagram(drafts: SopDraft[] | undefined, blocks: MermaidBlock[], index: number) {
  return drafts?.find(draft => resolveDiagram(blocks, draft.diagram) === index)
}

// Store the fields people filled in. Notes, links, export options and the
// generated destinations are intentionally absent.
export function makeSopDraft(doc: Sop, initial: Sop, diagram: DiagramRef): SopDraft | undefined {
  const rows = doc.steps.flatMap(({ nodeId, label, owner, description }, i) =>
    description || owner !== initial.steps[i].owner ? [{ nodeId, label, owner, description }] : [])
  const title = doc.title === initial.title ? undefined : doc.title
  if (!rows.length && title === undefined && !doc.purpose) return
  return { id: crypto.randomUUID(), diagram, title, purpose: doc.purpose, rows }
}

export function restoreSopDraft(initial: Sop, draft: SopDraft) {
  const doc = structuredClone(initial)
  const steps = new Map(doc.steps.map(step => [step.nodeId, step]))
  let skipped = 0
  for (const row of draft.rows) {
    const step = steps.get(row.nodeId)
    if (!step || step.label !== row.label) { skipped++; continue }
    step.owner = row.owner
    step.description = row.description
  }
  doc.title = draft.title ?? initial.title
  doc.purpose = draft.purpose
  return { doc, skipped }
}
