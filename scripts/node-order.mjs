import { pick } from './picker.mjs'
import { studio } from './studio.mjs'
import * as fc from 'fast-check'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

await studio(async ({ page, editor, inline, nodes, node, exportSvg, ready, load, shot }) => {
  const check = async (ids, vertical = false) => {
    const coords = await nodes.evaluateAll(
      (elements, ids) =>
        ids.map((id) => {
          const rect = elements.find((el) => el.dataset.id === id).getBoundingClientRect()
          return [rect.left, rect.right, rect.top, rect.bottom]
        }),
      ids,
    )
    for (let i = 1; i < coords.length; i++)
      assert.ok(
        coords[i - 1][vertical ? 3 : 1] < coords[i][vertical ? 2 : 0],
        JSON.stringify({ ids, coords }),
      )
  }
  const tab = async (id, hold = false) => {
    await node(id).click()
    await page.keyboard.down('Tab')
    if (hold) await page.keyboard.down('Tab')
    await inline.waitFor()
    if (hold) await page.keyboard.down('Tab')
    await page.keyboard.up('Tab')
    assert.ok(await inline.evaluate((el) => el === document.activeElement), 'Tab repeat left the new label')
    const offset = await inline.evaluate(async (field) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const box = field.getBoundingClientRect()
      const target = document.querySelector('.diagram .is-inline-editing').getBoundingClientRect()
      // Center on the node unless the larger field would extend outside the viewport.
      const stage = field.closest('.preview-stage')
      const view = stage.getBoundingClientRect()
      const left = Math.max(4, Math.min(stage.clientWidth - box.width - 4,
        target.left - view.left + (target.width - box.width) / 2))
      const top = Math.max(4, Math.min(stage.clientHeight - box.height - 4,
        target.top - view.top + (target.height - box.height) / 2))
      return {
        x: box.left - view.left - left,
        y: box.top - view.top - top,
      }
    })
    assert.ok(Math.abs(offset.x) < 2 && Math.abs(offset.y) < 2, 'Editor offset ' + JSON.stringify(offset))
  }
  const save = async (label) => {
    await inline.fill(label)
    await inline.press('Enter')
    await inline.waitFor({ state: 'hidden' })
    await ready()
  }
  // The default chart has a feedback arrow D→B. Verify both the parent order
  // and the *painted routes*, including the SVG saved to disk.
  const original = await editor.inputValue()
  // Reserved system shortcuts may never reach a webpage. Inject the flags
  // on real SVG elements to check every combination that does reach us.
  await node('B').click()
  await page.keyboard.press('Shift+Tab')
  assert.equal(await editor.inputValue(), original)
  assert.equal(await node('B').evaluate((el) => el === document.activeElement), false)
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('Tab', 'Enter'),
      fc.integer({ min: 1, max: 127 }),
      async (key, flags) => {
        const consumed = await node('B').evaluate(
          (el, { key, flags }) => {
            const event = new KeyboardEvent('keydown', {
              key,
              bubbles: true,
              cancelable: true,
              ctrlKey: !!(flags & 1),
              altKey: !!(flags & 2),
              metaKey: !!(flags & 4),
              shiftKey: !!(flags & 8),
              repeat: !!(flags & 16),
              isComposing: !!(flags & 32),
              keyCode: flags & 64 ? 229 : 0,
            })
            return !el.dispatchEvent(event)
          },
          { key, flags },
        )
        assert.equal(consumed, false)
        assert.equal(await editor.inputValue(), original)
      },
    ),
    { seed: 77212, numRuns: 80, endOnFailure: true },
  )
  const geometry = () =>
    nodes.evaluateAll((elements) =>
      Object.fromEntries(
        elements.map((n) => {
          const r = n.getBoundingClientRect()
          return [n.dataset.id, [r.x + r.width / 2, r.y + r.height / 2]]
        }),
      ),
    )
  const branchRoutes = async (horizontal, svg = '') => {
    const paths = await page.evaluate(
      ({ horizontal, svg }) => {
        const root = svg
          ? new DOMParser().parseFromString(svg, 'image/svg+xml')
          : document.querySelector('.diagram')
        return ['C_E', 'newNode1_newNode3'].map((pair) => {
          const path = root.querySelector('path[id$="-L_' + pair + '_0"]') ??
            root.querySelector('g.edge[data-id="L_' + pair + '_0"] > path:not(.marker)')
          const length = path.getTotalLength()
          const samples = Array.from(
            { length: 41 },
            (_, i) => path.getPointAtLength((length * i) / 40)[horizontal ? 'y' : 'x'],
          )
          return [Math.min(...samples), Math.max(...samples)]
        })
      },
      { horizontal, svg },
    )
    assert.ok(paths[0][1] < paths[1][0], JSON.stringify(paths))
    for (const [min, max] of paths) assert.ok(max - min < 0.1, JSON.stringify(paths))
  }
  for (const direction of ['TD', 'LR', 'BT', 'RL']) {
    if (direction !== 'TD') await load(original.replace('flowchart TD', 'flowchart ' + direction))
    const horizontal = ['LR', 'RL'].includes(direction)
    const row = ['C', 'D', 'newNode1', 'newNode2']
    for (let i = 0; i < 2; i++) {
      await tab('B')
      await save('新节点')
    }
    const before = await geometry()
    await check(row, horizontal)
    await tab('newNode1', true)
    await check(row, horizontal)
    await check(['E', 'newNode3'], horizontal)
    await branchRoutes(horizontal)
    const after = await geometry()
    for (const [id, coords] of Object.entries(before)) {
      assert.ok(
        coords.every((n, i) => Math.abs(after[id][i] - n) < 1),
        JSON.stringify({ direction, id, coords, after: after[id] }),
      )
    }
    if (direction === 'TD') await shot('tab-branch-order')
    await save('新节点')
    const [file] = await Promise.all([page.waitForEvent('download'), exportSvg.click()])
    await branchRoutes(horizontal, await readFile(await file.path(), 'utf8'))
    await page.getByRole('button', { name: '撤销上一步操作' }).click()
    await ready()
    await check(row, horizontal)
    assert.equal(await nodes.count(), 8)
    await page.getByRole('button', { name: '重做上一步操作' }).click()
    await ready()
    await branchRoutes(horizontal)
    await tab('newNode2')
    await check(['E', 'newNode3', 'newNode4'], horizontal)
    await branchRoutes(horizontal)
    await inline.press('Escape')
    await ready()
  }
  console.log(
    'Default feedback chart, stable nodes and uncrossed paths in all four directions, preview and SVG OK',
  )
  const siblings = ['A', 'B', 'C']
  for (const [width, height, direction] of [
    [1280, 720, 'TD'],
    [1440, 900, 'LR'],
    [1920, 1080, 'BT'],
  ]) {
    await page.setViewportSize({ width, height })
    const source = 'flowchart ' + direction + '\nP[父]\nB[乙]\nA[甲]\nC[丙]\nP --> A\nP --> B\nP --> C'
    await load(source)
    const verify = () => check(siblings, direction === 'LR')
    await verify()
    await tab('B', true)
    await verify()
    assert.equal(await nodes.count(), 5)
    await shot('tab-' + direction)
    await save('乙的下级')
    await verify()
    await tab('B')
    await save('乙的第二个下级')
    await verify()
    await check(['newNode1', 'newNode2'], direction === 'LR')
    const updated = await editor.inputValue()
    assert.deepEqual(updated.match(/P --> [ABC]/g), source.match(/P --> [ABC]/g))
    for (const action of ['撤销（Cmd/Ctrl+Z）', '重做（Cmd/Ctrl+Shift+Z）']) {
      await page.getByTitle(action, { exact: true }).click()
      await ready()
      await verify()
    }
    assert.equal(await editor.inputValue(), updated)
    const [file] = await Promise.all([page.waitForEvent('download'), exportSvg.click()])
    const positions = await page.evaluate(
      ({ svg, axis }) => {
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        return ['A', 'B', 'C'].map(
          (id) =>
            (doc.querySelector('[id*="-flowchart-' + id + '-"]') ?? doc.querySelector('g.node[data-id="' + id + '"]')).transform.baseVal.consolidate().matrix[axis],
        )
      },
      { svg: await readFile(await file.path(), 'utf8'), axis: direction === 'LR' ? 'f' : 'e' },
    )
    assert.ok(positions[0] < positions[1] && positions[1] < positions[2])
    console.log('Tab, repeat, undo, redo and SVG', width, direction, positions)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await load('flowchart TD\nP --> A\nP --> B\nP --> C\nA --> D\nC --> D')
  await check(siblings)
  await tab('B')
  await check(siblings)
  await page.keyboard.press('Escape')
  await ready()
  await load('flowchart TD\nA[甲]\nB[乙]\nC[丙]\nP --> A\nP --> B\nP --> C')
  const toggle = page.locator('button').filter({ hasText: '排序模式' }).first()
  await toggle.click()
  await node('C').dragTo(node('A'), { steps: 10 })
  await ready()
  await toggle.click()
  await check(['C', 'A', 'B'])
  await tab('A')
  await check(['C', 'A', 'B'])
  await page.keyboard.press('Escape')
  await ready()
  await load('~~~mermaid\n---\nconfig:\n  layout: dagre\n---\nmindmap\n  父\n    甲\n    乙\n    丙\n~~~')
  await tab('node_2')
  await check(['node_1', 'node_2', 'node_4'])
  await save('乙的下级')
  assert.deepEqual(await nodes.evaluateAll((ns) => ns.map((n) => n.textContent.trim())), [
    '父',
    '甲',
    '乙',
    '乙的下级',
    '丙',
  ])
  const layout = page.getByLabel('脑图布局', { exact: true })
  for (const algorithm of ['dagre', 'cose-bilkent']) {
    const code = '---\nconfig:\n  layout: ' + algorithm + '\n---\nmindmap\n  父\n    甲\n    乙\n    丙'
    await load(code)
    for (const mode of ['radial', 'tree', 'source']) {
      await pick(layout, mode)
      await ready()
      const row = await nodes.evaluateAll((elements) =>
        elements.slice(1).map((el) => el.getBoundingClientRect().top),
      )
      const isTree = mode === 'tree' || (mode === 'source' && algorithm === 'dagre')
      assert.equal(Math.max(...row) - Math.min(...row) < 1, isTree, JSON.stringify({ row, mode, algorithm }))
      if (isTree) await check(['node_1', 'node_2', 'node_3'])
      assert.equal(await editor.inputValue(), code)
    }
    await pick(layout, 'tree')
    await ready()
    await tab('node_2')
    await check(['node_1', 'node_2', 'node_4'])
    await page.keyboard.press('Escape')
    await ready()
    await pick(layout, 'source')
    await ready()
  }
  const body = 'P[父]\nB[乙]\nA[甲]\nC[丙]\nP --> A\nP --> B\nP --> C'
  for (const [source, vertical] of [
    ['flowchart TD\nsubgraph S[组]\n' + body + '\nend', false],
    ['flowchart LR\nsubgraph S[组]\n' + body + '\nend\nX --> P', true],
    ...['P --> A', 'P --> B', 'P --> C', 'A --> A', 'B --> B', 'C --> C'].map((extra) => [
      'flowchart TD\n' + body + '\n' + extra,
      false,
    ]),
    ['flowchart TD\n' + body + '\nA --> D\nD --> P', false],
  ]) {
    await load(source)
    await check(siblings, vertical)
    await tab('B')
    await check(siblings, vertical)
    await page.keyboard.press('Escape')
    await ready()
  }
  for (const dir of ['TD', 'BT', 'LR', 'RL']) {
    for (const extra of ['Y --> D\nD --> Y', 'Z --> D\nD --> E\nE --> Z', 'S --> X', 'S --> Q\nQ --> X']) {
      const diagram = [
        'flowchart ' + dir,
        'S[开始]',
        'P[选择]',
        'Z[丙]',
        'Y[乙]',
        'X[甲]',
        'S --> P',
        'P --> X',
        'P --> Y',
        'P --> Z',
        extra,
      ]
      await load(diagram.join('\n'))
      const verify = () => check(['X', 'Y', 'Z'], dir === 'LR' || dir === 'RL')
      await verify()
      await tab('X')
      await verify()
      await inline.press('Escape')
      await ready()
    }
  }
  // The editor inserts beside B, which changes the global indices of both
  // styled edges. Check the painted paths, not only the rewritten source.
  const styled = [
    'flowchart TD',
    'P --> A',
    'P --> B',
    'P --> C',
    'A --> D',
    'C --> Z',
    'linkStyle 3 stroke:#dc143c,stroke-width:4px',
    'linkStyle 4 stroke:#7733cd,stroke-width:2px',
  ].join('\n')
  const strokes = () =>
    page
      .locator('.diagram path.flowchart-link, .diagram g.edge.flowchart-link > path[data-id]')
      .evaluateAll((paths) =>
        Object.fromEntries(paths.map((path) => [path.dataset.id, getComputedStyle(path).stroke])),
      )
  await load(styled)
  const colors = await strokes()
  assert.equal(colors.L_A_D_0, 'rgb(220, 20, 60)')
  assert.equal(colors.L_C_Z_0, 'rgb(119, 51, 205)')
  await tab('B')
  await check(['D', 'newNode1', 'Z'])
  assert.deepEqual(await strokes(), { ...colors, L_B_newNode1_0: colors.L_P_B_0 })
  await save('新节点')
  for (const id of ['newNode1', 'D']) {
    await node(id).click()
    await page.keyboard.press('Control+Backspace')
    await node(id).waitFor({ state: 'detached' })
    await ready()
    if (id === 'D') delete colors.L_A_D_0
    assert.deepEqual(await strokes(), colors)
  }
  const chinese = 'flowchart TD\n父 --> 甲\n父 --> 乙\n父 --> 丙'
  await load(chinese)
  await tab('乙', true)
  await check(['甲', '乙', '丙'])
  await save('乙的下级')
  assert.equal(
    await editor.inputValue(),
    chinese.replace('父 --> 乙', '父 --> 乙\n乙 --> newNode1["乙的下级"]'),
  )
  const ids = ['15', '14', '13', 'A', 'step-1', 'N_2', 'Z', '甲', '乙2']
  await fc.assert(
    fc.asyncProperty(
      fc.shuffledSubarray(ids, { minLength: 3 }),
      fc.constantFrom('TD', 'LR', 'RL', 'BT'),
      fc.nat(),
      async (order, dir, n) => {
        const root = 'P' + n
        const source = [
          'flowchart ' + dir,
          ...order.toReversed().map((id) => id + '[同名]'),
          ...order.map((id) => root + ' --> ' + id),
        ].join('\n')
        await load(source)
        const vertical = dir === 'LR' || dir === 'RL'
        await check(order, vertical)
        const target = order[n % order.length]
        await tab(target)
        await check(order, vertical)
        assert.equal(await editor.inputValue(), source)
        await save('确认步骤')
        assert.ok((await editor.inputValue()).includes(target + ' --> newNode1['))
      },
    ),
    { numRuns: 20, seed: 78139, endOnFailure: true },
  )
  console.log('Sibling order OK')
})

await studio(async ({ page, load, ready, node, editor, button }) => {
  const source = 'flowchart LR\n A --> B --> C --> D --> E --> F --> G --> H'
  await load(source)
  const zoom = page.getByLabel('预览缩放', { exact: true })
  const width = async () => (await node('B').boundingBox()).width
  const before = await width()
  await pick(zoom, 'lock')
  await page.getByText('已锁定', { exact: true }).waitFor()
  assert.ok(Math.abs(await width() - before) < 1)
  assert.equal(await editor.inputValue(), source)
  await node('B').click()
  await page.keyboard.press('Control+Backspace')
  await node('B').waitFor({state:'detached'})
  await ready()
  assert.ok(await node('A').isVisible())
  await button('新建文档').click()
  await page.locator('dialog[open]').getByText('流程图', {exact:true}).click()
  await button('创建并打开').click()
  await page.locator('dialog[open]').waitFor({state:'hidden'})
  await ready()
  assert.equal(await zoom.getAttribute('value'), 'fit')
})
