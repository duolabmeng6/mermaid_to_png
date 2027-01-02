import { pick } from './picker.mjs'
import assert from 'node:assert/strict'
import { checkResize, downloadFrom, studio, reloadSaved } from './studio.mjs'

await studio(async ({ page, editor, node, nodes, load, ready, inline, exportSvg, shot }) => {
  const zoom = page.getByLabel('预览缩放', { exact: true })
  const menu = page.getByRole('menu')
  const dismiss = async () => {
    await page.keyboard.press('Escape')
    await ready()
  }
  const label = page.getByLabel('连接线文字', { exact: true })
  const edges = page.locator('.diagram path.edge-hit-area')
  const expectSelected = async (ids) => {
    const expected = ids.toSorted()
    const read = (selector) =>
      nodes.evaluateAll(
        (items, selector) =>
          items
            .filter((n) => n.matches(selector))
            .map((n) => n.dataset.id)
            .sort(),
        selector,
      )
    assert.deepEqual(await read('.is-node-selected'), expected)
    assert.deepEqual(await read('[aria-pressed=true]'), expected)
  }
  const focus = async (locator) => {
    await page.waitForFunction((el) => document.activeElement === el, await locator.elementHandle())
    const [stage, box] = await Promise.all([
      page.locator('.preview-stage').boundingBox(),
      locator.boundingBox(),
    ])
    assert.ok(
      box.x >= stage.x &&
        box.y >= stage.y &&
        box.x + box.width <= stage.x + stage.width + 1 &&
        box.y + box.height <= stage.y + stage.height + 1,
      JSON.stringify({ stage, box }),
    )
  }
  const wide = 'flowchart TD\n' + Array.from({ length: 26 }, (_, i) => 'Root --> X' + i).join('\n')
  await pick(zoom, '1')
  for (const direction of ['TD', 'LR', 'BT', 'RL']) {
    await load(wide.replace('TD', direction))
    await page.getByRole('button', { name: '回到左上角' }).click()
    await page.getByRole('button', { name: '插入节点', exact: true }).click()
    await menu.getByRole('menuitem').filter({ hasText: '插入矩形节点' }).click()
    await page.getByRole('button', { name: '插入并重绘', exact: true }).click()
    const created = node('newNode1')
    await created.waitFor()
    await focus(created)
    await expectSelected(['newNode1'])
  }
  await pick(zoom, 'fit')
  await load(wide)
  // A zoom can move every obstacle without replacing the SVG. A toolbar
  // kept open across the change must agree with a freshly measured one.
  const quick = page.locator('.node-quick')
  const checkMap = await checkResize(page)
  await node('Root').click()
  for (const value of ['1', 'fit']) {
    await pick(zoom, value)
    await page.getByRole('button', { name: '小地图', exact: true }).waitFor({ state: value === 'fit' ? 'hidden' : 'visible' })
    await node('X12').click()
    await quick.waitFor()
    const moved = await quick.boundingBox()
    await dismiss()
    await quick.waitFor({ state: 'detached' })
    await node('X12').click()
    await quick.waitFor()
    assert.deepEqual(await quick.boundingBox(), moved)
  }
  await checkMap()
  await dismiss()
  await node('Root').click({ button: 'right' })
  assert.ok((await menu.innerText()).includes('编辑节点文字'), await menu.innerText())
  await expectSelected(['Root'])
  await shot('small-node-menu')
  await dismiss()
  await node('X1').click({ modifiers: ['Shift'] })
  await node('X2').click({ modifiers: ['Control'] })
  await expectSelected(['Root', 'X1', 'X2'])
  await node('X1').click({ button: 'right' })
  assert.ok((await menu.innerText()).includes('已选 3 个节点'))
  await dismiss()
  await node('X2').click({ modifiers: ['Shift'] })
  await expectSelected(['Root', 'X1'])
  await page.locator('.diagram-viewport').click({ position: { x: 8, y: 8 } })
  await expectSelected([])
  const canvas = page.locator('.diagram-viewport')
  await canvas.click({ position: { x: 8, y: 8 }, button: 'right' })
  await menu.waitFor()
  await canvas.click({ position: { x: 2, y: 2 } })
  await menu.waitFor({ state: 'detached' })
  await pick(zoom, '1')
  await node('X1').click()
  await page.keyboard.press('Enter')
  const sibling = node('newNode1')
  await sibling.waitFor()
  await inline.press('Enter')
  await ready()
  await focus(sibling)
  await expectSelected(['newNode1'])
  await page.keyboard.press('Tab')
  await inline.waitFor()
  await focus(inline)
  await dismiss()
  await focus(sibling)
  assert.equal(await node('newNode2').count(), 0)
  await page.keyboard.press('Tab')
  await inline.fill('第二级')
  await inline.press('Enter')
  await ready()
  await focus(node('newNode2'))
  await expectSelected(['newNode2'])
  await page.keyboard.press('Control+Backspace')
  await node('newNode2').waitFor({ state: 'detached' })
  assert.ok(!(await editor.inputValue()).includes('newNode2'))
  await pick(zoom, 'fit')
  // Fitted extreme nodes are narrower than a usable editor. Editing them
  // must neither crop the input nor introduce scrollbars into a fitted scene.
  for (const direction of ['TD', 'BT', 'LR', 'RL']) {
    const graph =
      'flowchart ' +
      direction +
      '\n' +
      Array.from({ length: 26 }, (_, i) => 'R --> N' + i + '[乙]').join('\n')
    await load(graph)
    for (const id of ['N0', 'N25']) {
      assert.equal(await editor.inputValue(), graph)
      await node(id).click()
      await page.keyboard.press('Tab')
      await inline.waitFor()
      await focus(inline)
      const contained = await page
        .locator('.preview-stage')
        .evaluate(
          (stage) => stage.scrollWidth <= stage.clientWidth && stage.scrollHeight <= stage.clientHeight,
        )
      assert.ok(contained, direction + ' ' + id)
      if (direction === 'TD' && id === 'N0') await shot('tab-fitted-edge')
      await dismiss()
    }
  }
  await pick(zoom, '1')
  for (const count of [3, 4, 5, 7]) {
    const graph = Array.from({ length: count }, (_, i) => 'R --> N' + i).join('\n')
    await load('flowchart TD\n' + graph + '\nN' + (count - 1) + ' --> P1 --> P2 --> P3')
    await node('P3').click()
    await page.keyboard.press('Tab')
    await inline.waitFor()
    await focus(inline)
    const visible = await page.locator('#inline-keys').evaluate((hint) => {
      const box = hint.getBoundingClientRect()
      const field = document.querySelector('.inline-node-editor').getBoundingClientRect()
      return (
        box.width > 0 && box.height > 0 &&
        box.x >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
        (box.right <= field.left ||
          box.left >= field.right ||
          box.bottom <= field.top ||
          box.top >= field.bottom)
      )
    })
    assert.ok(visible, 'Tab confirmation overlaps the new label')
    await dismiss()
  }
  await pick(zoom, 'fit')
  await load('flowchart TD\nA[源] --> B[目标]')
  assert.equal(await edges.count(), 1)
  const point = (index = 0) =>
    edges.nth(index).evaluate((path) => {
      const p = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM())
      return [p.x, p.y]
    })
  for (const scale of ['fit', '0.5', '1', '1.25']) {
    await pick(zoom, scale)
    await ready()
    const [x, y] = await point()
    await page.mouse.dblclick(x + 9, y)
    await label.waitFor()
    // Both endpoints and the selected wire should remain visible. In a
    // vertical chart the editor sits just beside the wider endpoint.
    const box = await page.locator('.edge-inline-editor').boundingBox()
    const [source, target] = await Promise.all([node('A').boundingBox(), node('B').boundingBox()])
    const gap = Math.max(box.x - Math.max(source.x + source.width, target.x + target.width),
      Math.min(source.x, target.x) - box.x - box.width)
    assert.ok(Math.abs(gap - 12) < 2 && Math.abs(box.y + box.height / 2 - y) < 3,
      JSON.stringify({ box, x, y, source, target }))
    assert.ok(box.x >= 0 && box.x + box.width <= 1280)
    assert.equal(await page.locator('path.edge-hit-area.is-editing-edge').count(), 1)
    await dismiss()
    assert.equal(await page.locator('path.edge-hit-area.is-editing-edge').count(), 0)
    await focus(edges.first())
    await page.mouse.click(x + 12, y, { button: 'right' })
    assert.ok((await menu.innerText()).includes('插入独立节点'))
    await dismiss()
    await page.mouse.click(x - 9, y, { button: 'right' })
    assert.ok((await menu.innerText()).includes('源 → 目标'))
    await dismiss()
    await edges.first().press('Shift+F10')
    await menu.getByRole('menuitem').filter({ hasText: '编辑连接线文字' }).click()
    await label.waitFor()
    await dismiss()
  }
  await pick(zoom, '0.5')
  const parallel = 'flowchart TD\nA --> B\nA -->|中| B\nA -.-> C\nA -->|最后| B'
  await load(parallel)
  assert.equal(await edges.count(), 4)
  for (const [i, text] of ['', '中', '', '最后'].entries()) {
    await edges.nth(i).press('Enter')
    assert.equal(await label.inputValue(), text)
    await dismiss()
  }
  await edges.last().press('F2')
  assert.equal(await label.inputValue(), '最后')
  await dismiss()
  assert.equal(await editor.inputValue(), parallel)
  const [x, y] = await point(0)
  await page.mouse.dblclick(x, y)
  assert.equal(await label.inputValue(), '')
  await label.fill('新增')
  await label.press('Enter')
  await ready()
  const result = await editor.inputValue()
  assert.ok(result.includes('新增') && result.endsWith(parallel.slice(parallel.indexOf('A -->|中'))), result)
  await edges.nth(1).press('Shift+F10')
  await menu.getByRole('menuitem').filter({ hasText: '删除这条连线' }).click()
  await ready()
  assert.equal(await editor.inputValue(), result.replace('A -->|中| B\n', ''))
  await page.getByTitle('撤销（Cmd/Ctrl+Z）').click()
  await ready()
  assert.equal(await editor.inputValue(), result)
  const file = await downloadFrom(exportSvg)
  const { readFile } = await import('node:fs/promises')
  assert.doesNotMatch(
    await readFile(await file.path(), 'utf8'),
    /edge-hit-area|is-edge-editable|is-node-selected|is-node-editable/,
  )
  console.log('Small node, keyboard focus, selection and edge targeting OK')
  await pick(zoom, 'fit')
  const original = 'flowchart TD\n A{审核} -->|通过| B[原路退款]\n A -->|驳回| C[补充资料] --> A\n linkStyle 0,2 stroke:red\n linkStyle 1 stroke:blue'
  await load(original)
  await page.locator('.diagram .is-edge-label-editable').filter({ hasText: '通过' }).click({ button: 'right' })
  const insert = menu.getByRole('menuitem').filter({ hasText: '在此插入步骤' })
  await insert.click()
  const input = page.getByLabel('步骤名称')
  assert.match(await page.locator('#insert-keys').innerText(), /Enter\s*插入\s*Shift \+ Enter\s*换行/)
  await input.fill('主管复核')
  await shot('insert-step')
  await input.press('Enter')
  await node('newNode1').waitFor()
  await ready()
  const changed = await editor.inputValue()
  assert.equal(changed, original.replace('|通过| B', '|通过| newNode1["主管复核"] --> B')
    .replace('0,2 stroke', '0,1,3 stroke').replace('1 stroke:blue', '2 stroke:blue'))
  assert.equal(await edges.count(), 4)
  await shot('insert-result')
  await page.getByTitle('撤销（Cmd/Ctrl+Z）').click()
  await ready()
  assert.equal(await editor.inputValue(), original)
  await edges.first().press('Shift+F10')
  await insert.click()
  await input.press('Escape')
  assert.equal(await editor.inputValue(), original)
  // Simulate a commit rejected after the dialog opens. Exceed the command's limit
  // directly, bypassing the field's own maxlength, to exercise the final guard.
  await edges.first().press('Shift+F10')
  await insert.click()
  await input.evaluate(el => el.removeAttribute('maxlength'))
  const rejected = '审核'.repeat(2501)
  await input.fill(rejected)
  await input.press('Enter')
  await page.locator('.node-edit-form [role=alert]').waitFor()
  assert.equal(await input.evaluate(el => document.activeElement === el && el.value.slice(el.selectionStart, el.selectionEnd)), rejected)
  assert.equal(await editor.inputValue(), original)
  await page.getByRole('button', { name: '定位连线源码' }).click()
  await page.locator('.code-input:focus').waitFor()
  assert.equal(await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), original.split('\n')[1])
  const named = 'flowchart TD\n A{主管审批} refund@-->|通过| B[打款]\n A -->|备选| B\n A e1@-->|驳回| C[补充资料] --> A\n A back@-.->|其他| B\n A -->|重试| B\n linkStyle 0,4 stroke:red'
  await load(named)
  assert.equal(await edges.count(), 6)
  await page.locator('.diagram .is-edge-label-editable').filter({ hasText: '其他' }).click({ button: 'right' })
  assert.match(await menu.innerText(), /第 3\/4 条同向连线/)
  await insert.click()
  await input.fill('主管复核')
  await input.press('Enter')
  await node('newNode1').waitFor()
  await ready()
  assert.equal(await editor.inputValue(), named.replace('|其他| B', '|其他| newNode1["主管复核"] -.-> B')
    .replace('0,4 stroke', '0,4,5 stroke'))
  assert.equal(await edges.count(), 7)
  const compact = 'flowchart TD\n A[提交] --已签名--> B{主管审批}\n B-.驳回.->C[补资料]-->A\n B ==复核通过==> D[打款]\n linkStyle 1 stroke:red'
  await load(compact)
  await page.locator('.diagram .is-edge-label-editable').filter({ hasText: '驳回' }).click({ button: 'right' })
  await insert.click()
  await input.fill('说明原因')
  await input.press('Enter')
  await node('newNode1').waitFor()
  await ready()
  assert.equal(await editor.inputValue(), compact.replace('驳回.->C', '驳回.-> newNode1["说明原因"] -.-> C')
    .replace('1 stroke', '1,2 stroke'))
  // Another unparsed wire can make linkStyle renumbering unsafe even on a simple edge.
  const partial = 'flowchart TD\n A{审核} -->|通过| B[打款]\n A --> 财务.补充[补件] --> A\n linkStyle 0 stroke:red'
  await load(partial)
  await edges.first().press('Shift+F10')
  assert.equal(await insert.count(), 0)
  await menu.getByRole('menuitem').filter({ hasText: '定位连线源码' }).click()
  await page.locator('.code-input:focus').waitFor()
  assert.equal(await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), partial.split('\n')[1])
  assert.equal(await editor.inputValue(), partial)
  const grouped = '# 组合连线\n~~~mermaid\nflowchart LR\n  A & B --> C\n~~~'
  await load(grouped)
  await edges.first().press('Shift+F10')
  await menu.getByRole('menuitem').filter({ hasText: '定位连线源码' }).click()
  await page.locator('.code-input:focus').waitFor()
  assert.equal(await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), '  A & B --> C')
  assert.equal(await editor.inputValue(), grouped)
  console.log('Edge step · mouse and keyboard, styles, undo, cancel and grouped source navigation OK')
})

await studio(async ({ page, node, load, shot }) => {
  const labels = '提交合同 核对供应商 业务负责人审核 检查预算 核实商户信息 法务审核 确认税率 开具发票 核对开票金额 财务复核 经理确认 安排付款批次 生成付款单 核对收款账户 审批付款 出纳付款 通知供应商 对账 月末结转 归档合同'.split(' ')
  const zoom = page.getByRole('combobox', { name: '预览缩放' })
  const field = page.getByLabel('查找节点')
  const stage = page.locator('.preview-stage')
  const result = page.locator('.node-search [role=status]')
  const visible = async (id, position) => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const [box, panel] = await Promise.all([node(id).boundingBox(), stage.boundingBox()])
    assert.ok(box.y >= panel.y && box.y + box.height <= panel.y + panel.height, id + ' outside vertical viewport')
    assert.ok(box.x >= panel.x && box.x + box.width <= panel.x + panel.width, id + ' outside horizontal viewport')
    assert.equal(await result.innerText(), position)
  }
  for (const direction of ['TD', 'LR']) {
    await load('flowchart ' + direction + '\n' + labels.map((text, i) => 'N' + i + '[' + text + ']').join(' --> '))
    await field.fill('核对收款账户')
    await field.press('Enter')
    await visible('N13', '1/1')
    await pick(zoom, '1')
    await visible('N13', '1/1')
    await shot('search-zoom-' + direction)
    await pick(zoom, 'fit')
    await visible('N13', '1/1')
    await field.fill('核对')
    await field.press('Shift+Enter')
    await pick(zoom, '1.25')
    await visible('N13', '3/3')
    await field.press('Shift+Enter')
    await visible('N8', '2/3')
    await pick(zoom, 'fit')
    await visible('N8', '2/3')
    await field.press('Escape')
  }
  // A tiny auto-fit hit should be readable without having to learn zoom first.
  const wide = 'flowchart TD\n' + labels.map((text, i) => '  A --> D' + i + '[' + text + ']').join('\n')
  await load(wide)
  const size = async () => (await node('D1').boundingBox()).height
  const tiny = await size()
  assert.ok(tiny < 20)
  const selection = () => page.locator('.code-input').evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))
  await field.fill('核对')
  await field.press('Enter')
  await visible('D1', '1/3')
  assert.ok(await size() > 32)
  assert.equal(await selection(), 'A --> D1[核对供应商]')
  await field.press('Shift+Enter')
  await visible('D13', '3/3')
  assert.equal(await selection(), 'A --> D13[核对收款账户]')
  assert.ok(await field.evaluate(el => el === document.activeElement))
  await shot('search-readable')
  await page.getByRole('button', { name: '重新适应窗口' }).click()
  await visible('D13', '3/3')
  assert.ok(Math.abs(await size() - tiny) < 1)
  for (const preset of ['lock', '0.5']) {
    await pick(zoom, preset)
    const manual = await size()
    await field.press('Enter')
    await visible('D1', '1/3')
    assert.ok(Math.abs(await size() - manual) < 1)
    await pick(zoom, 'fit')
    await field.press('Shift+Enter')
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await load('flowchart LR\n' + Array.from({ length: 100 }, (_, i) =>
    'Begin[差旅申请] --> Item' + (i + 1) + '[第' + (i + 1) + '期主管审核]').join('\n'))
  await pick(zoom, '1')
  await field.fill('第100期')
  await field.press('Enter')
  await visible('Item100', '1/1')
  const map = page.locator('.preview-body .map')
  const unobstructed = async target => {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    const [a, b] = await Promise.all([map.boundingBox(), target.boundingBox()])
    assert.ok(a.width > 0 && b.width > 0 && (a.x + a.width <= b.x || b.x + b.width <= a.x ||
      a.y + a.height <= b.y || b.y + b.height <= a.y), JSON.stringify({ map: a, node: b }))
  }
  await unobstructed(node('Item100'))
  await page.getByRole('button', { name: '小地图', exact: true }).click()
  await map.locator('img').evaluate(el => el.decode())
  await unobstructed(node('Item100'))
  await unobstructed(page.locator('.node-quick'))
  await shot('search-map')
  await node('Item100').dblclick()
  const input = page.locator('.inline-node-editor')
  await input.waitFor()
  await unobstructed(input)
  await input.press('Escape')
  await pick(zoom, '1.25')
  await unobstructed(node('Item100'))
  await field.fill('第1期')
  await field.press('Enter')
  await visible('Item1', '1/1')
  await unobstructed(node('Item1'))
  const code = page.locator('.code-input')
  const before = await code.inputValue()
  await field.press('F2')
  assert.equal(await input.inputValue(), '第1期主管审核')
  assert.ok(await input.evaluate(el => el === document.activeElement && el.selectionEnd - el.selectionStart === el.value.length))
  await page.keyboard.insertText('本期主管复核')
  await input.press('Enter')
  await page.locator('.is-node-editable[data-id="Item1"]:focus').filter({ hasText: '本期主管复核' }).waitFor()
  const edited = await code.inputValue()
  assert.ok(edited.includes('本期主管复核') && edited.includes('第100期主管审核'))
  await page.keyboard.press('F2')
  await input.fill('取消这个名字')
  await input.press('Escape')
  assert.equal(await code.inputValue(), edited)
  await page.keyboard.press('Control+z')
  assert.equal(await code.inputValue(), before)
  await field.fill('第1期')
  await field.press('Enter')
  await node('Item2').click()
  await field.press('F2')
  assert.equal(await input.count(), 0, 'never rename a different selection through a stale search')
  await field.fill('找不到的步骤')
  await field.press('F2')
  assert.equal(await input.count(), 0)
  console.log('F2 · search, rename, cancel, undo and no stale match OK')
  console.log('Minimap · active search result and inline editor stay clear in corner at two zoom levels')
  console.log('Dropdown zoom · current search hit remains visible with one or multiple hits, vertical and horizontal OK')
})

await studio(async ({page, node, load, editor, ready}) => {
  const source = 'flowchart LR\n A --> B[审核] --> C[审核]'
  await load(source)
  const bar = page.getByRole('group', {name:'节点快捷操作'})
  const shape = bar.getByRole('button', {name:'形状'})
  for (const [width,height] of [[1280,720],[1440,900],[1920,1080]]) {
    await page.setViewportSize({width,height})
    await node('B').click()
    await shape.waitFor()
    const box = await bar.boundingBox()
    const stage = await page.locator('.preview-stage').boundingBox()
    assert.ok(box.x >= stage.x && box.x + box.width <= stage.x + stage.width)
  }
  await node('B').press('Alt+F10')
  assert.ok(await shape.evaluate(el => el === document.activeElement))
  await shape.press('Enter')
  await page.getByRole('menuitem', {name:'判断节点',exact:true}).waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await shape.evaluate(el => el === document.activeElement))
  await pick(page.getByLabel('预览缩放', { exact: true }), '1')
  await node('B').dispatchEvent('wheel', {ctrlKey:true,deltaY:-Math.log(2)/0.002,bubbles:true})
  await node('B').click()
  await shape.waitFor()
  await page.getByRole('button', {name:'全屏预览',exact:true}).click()
  await node('B').click()
  await shape.waitFor()
  await page.getByRole('button', {name:'退出全屏',exact:true}).click()
  await node('B').click()
  await shape.click()
  await page.getByRole('menuitem', {name:'判断节点',exact:true}).click()
  await page.waitForFunction(() => document.querySelector('.code-input').value.includes('B{'))
  await ready()
  assert.equal(await editor.inputValue(), source.replace('B[审核]', 'B{审核}'))
  await node('B').click()
  await node('C').click({modifiers:['Shift']})
  await shape.waitFor({state:'hidden'})
  await bar.getByText('颜色').waitFor()
  await page.keyboard.press('Escape')
  await bar.waitFor({state:'hidden'})
})

await studio(async ({ page, load, editor, ready, button }) => {
  const source = 'flowchart LR\n S --> A\n A -->|通过| B\n A -->|驳回| B\n B --> A\n B --> E\n linkStyle 1 stroke:#187854,stroke-width:2px'
  await load(source)
  const open = async () => {
    await page.locator('.diagram path[data-id="L_A_B_2"] + .edge-hit-area').press('Shift+F10')
    await page.getByRole('menuitem', {name:'连线外观'}).click()
  }
  await open()
  await button('应用外观').click()
  await page.waitForFunction(() => document.querySelector('.code-input').value.includes('linkStyle 2 '))
  await ready()
  const strokes = await page.locator('.diagram path.flowchart-link, .diagram g.edge.flowchart-link > path[data-id]').evaluateAll(paths =>
    Object.fromEntries(paths.map(p => [p.dataset.id, [getComputedStyle(p).stroke, getComputedStyle(p).strokeWidth]])))
  assert.deepEqual(strokes.L_A_B_0, ['rgb(24, 120, 84)', '2px'])
  assert.deepEqual(strokes.L_A_B_2, ['rgb(239, 68, 68)', '3px'])
  assert.ok(strokes.L_B_A_0 && strokes.L_S_A_0)
  assert.deepEqual(strokes.L_B_A_0, strokes.L_S_A_0)
  const painted = await editor.inputValue()
  for (const [action, expected] of [['撤销（Cmd/Ctrl+Z）', source], ['重做（Cmd/Ctrl+Shift+Z）', painted]]) {
    await page.getByTitle(action).click()
    await ready()
    assert.equal(await editor.inputValue(), expected)
  }
  await reloadSaved(page, painted)
  await ready()
  assert.equal(await editor.inputValue(), painted)
  await open()
  await button('恢复原样').click()
  await page.waitForFunction(s => document.querySelector('.code-input').value === s, source)
  assert.equal(await editor.inputValue(), source)
})

await studio(async ({ page, node, inline, editor, load, ready }) => {
  const bar = page.getByRole('group', { name: '节点快捷操作' })
  for (const [source, id] of [['flowchart TD\n A[起点] --> B[办理]', 'B'], ['mindmap\n  root\n    办理', 'node_0']]) {
    await load(source)
    await node(id).click()
    await bar.getByRole('button', { name: id === 'B' ? '下一步' : '添加分支', exact: true }).click()
    await inline.fill('完成校验')
    await inline.press('Enter')
    await ready()
    assert.match(await editor.inputValue(), /完成校验/)
  }
})
