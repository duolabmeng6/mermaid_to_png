import { namedRole } from './flowSop'
import { headerName, type FlowColumns, type tableFlow } from './tableFlow'
import { fitsSopRow, type SopDraft } from './sopDraft'

// Only the table dialog may request local notes. Never put people or deadlines
// in the generated Mermaid, a diagram export, or a WebDAV companion.
export function tableSop([names, ...data]: string[][], columns: FlowColumns, steps: ReturnType<typeof tableFlow>['steps']) {
  const headers = names.map((name, i) => Object.values(columns).includes(i) ? '' : headerName(name))
  const owner = /^(?:责任人|负责人|办理人|经办人|owner|assignee)$/i
  const due = /^(?:(?:办理|处理|完成)?时限|deadline)$/i
  const who = headers.findIndex(h => owner.test(h)), when = headers.findIndex(h => due.test(h))
  const fields = headers.filter(h => owner.test(h) || due.test(h))
  if (!fields.length) return
  if (fields.length > Number(who >= 0) + Number(when >= 0))
    return { error: '负责人或时限有多列，无法带入 SOP。请为每项保留一列。' }

  const rows = new Map<string, SopDraft['rows'][number]>()
  for (const [i, row] of data.entries()) {
    const label = row[columns.from], person = row[who], time = row[when] && '时限：' + row[when]
    if (!person && !time) continue
    const step = rows.get(label) ?? { nodeId: steps.get(label)!.id, label, owner: '', description: '' }
    if ((person && step.owner && step.owner !== person) || (time && step.description && step.description !== time))
      return { error: '第 ' + (i + 2) + ' 行与同名步骤的负责人或时限不一致，无法带入 SOP。' }
    step.owner ||= person || ''
    step.description ||= time || ''
    if (!fitsSopRow(step)) return { error: '第 ' + (i + 2) + ' 行的负责人或时限过长，无法带入 SOP。' }
    rows.set(label, step)
  }
  for (const step of rows.values()) step.owner ||= namedRole(step.label)
  if (rows.size) return { fields: fields.join('、'), rows: [...rows.values()] }
}
