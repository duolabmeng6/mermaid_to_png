import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(process.env.STUDIO_URL || 'http://localhost:5173')
  await page.waitForSelector('.is-node-editable')
  console.log(
    await page.evaluate(async () => {
      const api = await import('/src/utils/editFlowchartNode.ts')
      const ids = Array.from({ length: 250 }, (_, i) => 'N' + i)
      const edges = ids.slice(1).map((id, i) => 'L_' + ids[i] + '_' + id + '_0')
      const times = []
      for (let i = 0; i < 7; i++) {
        const start = performance.now()
        const repeats = api.indexFlowchartNodes ? 500 : 1
        for (let run = 0; run < repeats; run++) {
          const index = api.indexFlowchartNodes?.(ids) ?? ids
          edges.forEach((edge, j) => {
            const match = api.getFlowchartEdgeFromDomId(edge, index)
            if (match?.fromNodeId !== ids[j] || match.toNodeId !== ids[j + 1]) throw Error(edge)
          })
        }
        times.push((performance.now() - start) / repeats)
      }
      return { edgeLookupMs: times }
    }),
  )
  console.dir(
    await page.evaluate(async () => {
      const mm = await import('/src/utils/editMindmapNode.ts')
      const flow = await import('/src/utils/editFlowchartNode.ts')
      const selected = Array.from({ length: 200 }, (_, i) => 1 + i * 2)
      const branches = Array.from({ length: 400 }, (_, i) => 'N' + (i + 1))
      const tree = 'mindmap\n 根\n' + branches.map((id) => '  ' + id).join('\n')
      const graph = 'flowchart TD\n' + branches.map((id) => ' Root --> ' + id).join('\n')
      const folded =
        'mindmap\n 根\n' +
        branches
          .slice(0, 150)
          .map((id) =>
            mm
              .toggleMindmapBranch('mindmap\n 根\n  ' + id + '\n   叶', 1)
              .split('\n')
              .slice(2)
              .join('\n'),
          )
          .join('\n')
      function measure(operation, valid) {
        const results = []
        const warmup = performance.now()
        if (!valid(operation())) throw Error('incorrect benchmark warmup')
        // Accumulate many sub-millisecond calls before reading Chrome's clock.
        const repeats = Math.max(1, Math.min(500, Math.ceil(25 / (performance.now() - warmup))))
        for (let i = 0; i < 7; i++) {
          let result
          const start = performance.now()
          for (let run = 0; run < repeats; run++) result = operation()
          results.push((performance.now() - start) / repeats)
          if (!result || !valid(result)) throw Error('incorrect benchmark result')
        }
        return { repeats, median: results.toSorted((a, b) => a - b)[3], samples: results }
      }
      return {
        deleteBranchesMs: measure(
          () => mm.deleteMindmapNodes(tree, selected),
          (s) => mm.getMindmapNodeStructure(s).length === 201,
        ),
        deleteNodesMs: measure(
          () =>
            flow.deleteFlowchartNodes(
              graph,
              selected.map((i) => 'N' + i),
            ),
          (s) => (s.match(/-->/g) ?? []).length === 200,
        ),
        expandBranchesMs: measure(
          () => mm.expandAllMindmapBranches(folded),
          (s) => mm.getMindmapNodeStructure(s).length === 301,
        ),
      }
    }),
    { depth: null },
  )
  const timings = []
  for (let i = 0; i < 5; i++) {
    const source =
      'flowchart LR\n' +
      Array.from({ length: 100 }, (_, j) => 'Root' + i + ' -->|edge| N' + j + '[Node ' + j + ']').join('\n')
    const start = performance.now()
    await page.locator('textarea:visible').first().fill(source)
    await page.waitForFunction(
      (id) =>
        document.querySelector('.is-node-editable[data-id="' + id + '"]') &&
        document.querySelectorAll('.edge-hit-area').length === 100,
      'Root' + i,
    )
    timings.push(Math.round(performance.now() - start))
  }
  console.log({ inputToEditableMs: timings })
} finally {
  await browser.close()
}
