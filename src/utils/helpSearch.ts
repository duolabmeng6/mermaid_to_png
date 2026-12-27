// Prefer the user's full terms (which can include sample text). If a whole
// question did not match, try the features mentioned in it instead.
const topics = /子流程|关联文档|流程演练|演练|回放|未走分支|情景|版本|对比|截图|表格|excel|ppt|word|sop|html|png|svg|webdav|markdown|ai|脑图|思维导图|流程图|审批|报销|连线|分支|模板|文档库|回收站|导入|导出/g
const verbs = new Set(['导入', '导出'])
const clean = (s: string) => s.normalize('NFKC').toLowerCase()
  .replace(/power\s*point|pptx?|幻灯片|演示文稿/g, 'ppt')
  .replace(/excel表格|xlsx/g, 'excel').replace(/子工作流|下级流程/g, '子流程')

export function searchHelp<T extends [string, ...unknown[]]>(guides: T[], query: string) {
  const input = clean(query).trim()
  const rows = guides.map(row => ({ row, title: clean(row[0]), text: clean(row.flat().join(' ')) }))
  function match(words: string[]) {
    return rows.filter(({ text }) => words.every(word => text.includes(word)))
      .sort((a,b) => words.reduce((n,w) => n + Number(b.title.includes(w)) - Number(a.title.includes(w)), 0))
      .map(({ row }) => row)
  }
  const direct = match(input.split(/[\s\p{P}]+/u).filter(Boolean))
  if (direct.length) return { items: direct, related: [] }
  const terms = [...new Set(input.match(topics) ?? [])]
  const topicsOnly = terms.filter(term => !verbs.has(term))
  const related = topicsOnly.length ? topicsOnly : terms
  const exact = terms.length ? match(terms) : []
  return exact.length ? { items: exact, related: terms } : { items: related.length ? match(related) : [], related }
}
