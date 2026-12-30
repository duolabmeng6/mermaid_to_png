import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { reloadSaved, studio } from './studio.mjs'

await studio(async ({ page, editor, load, ready, button }) => {
  const cases = JSON.parse(await readFile('scripts/layout-lab/f4.json', 'utf8'))
  const requests = []
  page.on('request', request => requests.push(request.url()))
  const svg = page.locator('.diagram svg').first()
  const positions = () => svg.locator('g.node').evaluateAll(nodes =>
    nodes.map(node => [node.dataset.id, node.getAttribute('transform')]))
  async function apply(name) {
    const before = await svg.getAttribute('id')
    await button(name).click()
    await page.waitForFunction(id => document.querySelector('.diagram svg')?.id !== id, before)
    await ready()
  }

  const source = cases[2]
  await load(source)
  if (new URL(page.url()).pathname.startsWith('/mermaid_to_png/')) {
    const loaded = await page.evaluate(() => performance.getEntriesByType('resource')
      .filter(({ name }) => name.includes('/mermaid-default-')).length)
    assert.equal(loaded, 1, 'Use a single Mermaid pipeline for the example and first custom diagram')
  }
  const geometry = await positions()
  assert.equal(geometry.length, 6)
  await button('图片排版 设置').click()
  assert.equal(await page.getByRole('group', { name: '流程图排版引擎' }).count(), 0)
  await apply('紧凑')
  assert.notDeepEqual(await positions(), geometry)
  await button('图片排版 收起').click()
  await button('图片排版 设置').click()
  await apply('撤销排版')
  assert.deepEqual(await positions(), geometry)
  await apply('手绘')
  assert.ok(await svg.locator('g.node[data-id="A"] > g > path').count() >= 2)
  await reloadSaved(page, source, 'handDrawn')
  await ready()
  await button('图片排版 设置').click()
  assert.equal(await button('手绘').getAttribute('aria-pressed'), 'true')
  await apply('标准')
  assert.deepEqual(await positions(), geometry)
  assert.equal(await editor.inputValue(), source)

  // Exercise stored settings from the last ELK-enabled version without changing the source.
  await reloadSaved(page, source)
  await ready()
  await page.addInitScript(() => {
    const key = 'mermaid-image-studio:documents:v1'
    const library = JSON.parse(localStorage.getItem(key))
    library.documents.find(doc => doc.id === library.activeId).settings.nodeSizing.engine = 'elk'
    localStorage.setItem(key, JSON.stringify(library))
  })
  await page.reload()
  await ready()
  assert.equal(await editor.inputValue(), source)
  assert.deepEqual(await positions(), geometry)
  for (const old of [
    source.replace('flowchart LR', 'flowchart-elk LR'),
    '---\nconfig:\n  layout: elk\n---\n' + source,
    '---\nconfig:\n  layout: dagre\n---\n' + source,
    '%%{init: {"layout":"elk"}}%%\n' + source,
  ]) {
    await load(old)
    assert.equal(await editor.inputValue(), old)
    assert.deepEqual(await positions(), geometry)
    assert.equal(await svg.locator('g.edge.flowchart-link').count(), 9)
  }
  // Old documents can also request an ELK layout outside flowcharts.
  // A valid SVG alone isn't enough if a fallback has dropped the labels.
  for (const [diagram, labels] of [
    ['mindmap\n  root((项目))\n    设计\n    测试\n      新增\n    发布', ['项目', '设计', '测试', '新增', '发布']],
    ['classDiagram\n  Invoice --> Payment', ['Invoice', 'Payment']],
    ['erDiagram\n  USER ||--o{ CLAIM : submits', ['USER', 'CLAIM', 'submits']],
    ['stateDiagram-v2\n  New --> Approved : 审核', ['New', 'Approved', '审核']],
  ]) {
    for (const layout of ['elk', 'elk.layered', 'dagre', 'layered']) {
      const old = '---\nconfig:\n  layout: ' + layout + '\n---\n' + diagram
      await load(old)
      assert.equal(await editor.inputValue(), old)
      const text = await svg.textContent()
      for (const label of labels) assert.ok(text.includes(label), layout + ' lost ' + label)
      if (diagram.startsWith('mindmap')) {
        const [root, first, second, child, last] = await svg.locator('.mindmap-node').evaluateAll(nodes =>
          nodes.map(n => n.getBoundingClientRect().toJSON()))
        assert.ok(first.top > root.bottom && child.top > second.bottom, layout + ' lost the top-down tree')
        assert.ok(first.right < second.left && second.right < last.left, layout + ' changed sibling order')
      }
    }
  }
  // A user-specified lane or compass layout is part of the document.
  // Keep its geometry and follow the default again on the next document.
  for (const name of ['swimlane', 'compass']) {
    const yaml = '---\nconfig:\n  layout: ' + name + '\n---\n' + source
    await load(yaml)
    assert.equal(await editor.inputValue(), yaml)
    const specialized = await positions()
    assert.notDeepEqual(specialized, geometry)
    assert.equal(specialized.length, geometry.length)
    await load('%%{init: {"layout":"' + name + '"}}%%\n' + source)
    assert.deepEqual(await positions(), specialized)
    assert.equal(await svg.locator('g.edge.flowchart-link').count(), 9)
    await load(source)
    assert.deepEqual(await positions(), geometry)
  }
  const resources = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name))
  assert.ok(![...resources, ...requests].some(url => /adapter-|elk-worker|layout-elk|dagre-d3-es/i.test(url)))
  console.log('Single layered renderer, legacy sources and settings, presets, undo, hand-drawn and reload OK')
})

// Break a final single-character line without changing explicit line breaks or source.
await studio(async ({ page, node, editor, load, inline, exportSvg, shot }) => {
  const code = 'flowchart LR\nA["提交差旅报销申请"] --> B["提交差旅报销申<br/>请"] --> C["申请编号 ABC-123"]\n' +
    'C --> D["请部门经理审批后由财务进行复核"]'
  await load(code)
  const lines = id => node(id).locator('text tspan').allTextContents()
  assert.deepEqual(await lines('A'), ['提交差旅', '报销申请'])
  assert.deepEqual(await lines('B'), ['提交差旅报销申', '请'])
  assert.ok((await lines('C')).includes('ABC-123'))
  assert.deepEqual(await lines('D'), ['请部门经理审批', '后由财务', '进行复核'])
  await shot('balanced-han')
  const [file] = await Promise.all([page.waitForEvent('download'), exportSvg.click()])
  const svg = await readFile(await file.path(), 'utf8')
  assert.match(svg, />提交差旅<\/tspan><tspan[^>]*>报销申请<\/tspan>/)
  await node('A').dblclick()
  assert.equal(await inline.inputValue(), '提交差旅报销申请')
  await inline.press('Escape')
  assert.equal(await editor.inputValue(), code)

  await load('flowchart TD\nA["差旅审批第426期"] --> B["财务报销第100批"] --> C["已报销2000.50元"]\n' +
    'C --> D["申请总数12345份"] --> E["报销金额3,000元"] --> F["差旅审批第426<br/>期"]')
  assert.deepEqual(await lines('A'), ['差旅审批', '第426期'])
  assert.deepEqual(await lines('B'), ['财务报销', '第100批'])
  assert.deepEqual(await lines('C'), ['已报销', '2000.50元'])
  assert.deepEqual(await lines('D'), ['申请总数', '12345份'])
  assert.deepEqual(await lines('E'), ['报销金额', '3,000元'])
  assert.deepEqual(await lines('F'), ['差旅审批第426', '期'])
  await shot('balanced-amounts')
  await node('C').dblclick()
  assert.equal(await inline.inputValue(), '已报销2000.50元')
  await inline.press('Escape')
})
