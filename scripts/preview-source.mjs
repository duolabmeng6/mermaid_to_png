// Run against pnpm dev to use the same sample catalog as the application.
import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

await studio(async ({ page, editor, load }) => {
  const samples = await page.evaluate(async () => (await import('/src/data/gallery.ts')).gallery)
  const labels = {
    json: 'browser', er: 'customer_id', markdown: '检查库存', flowchart: '补充需求', sequence: '显示实时预览',
    class: 'render()', gantt: '页面与编辑器', mindmap: '交通', state: '通过', journey: '比较价格',
    timeline: '原型设计', kanban: '设计评审', swimlane: '签收', event: 'Cart', fish: '交付延迟',
    cynefin: 'Complex', pie: '研发', xy: 'Jan', quadrant: '方案A', radar: 'alpha', sankey: 'Search',
    treemap: '产品', venn: 'API', git: 'feature', arch: 'Database', block: '客户端', tree: 'main.ts',
    packet: 'Flags', requirement: 'checkout', wardley: 'User', c40: '订单系统', c41: '商城',
    c42: '订单服务', c43: '用户', c44: '接口', rr0: 'key', rr1: '+', rr2: 'off', rr3: 'off', note: '登录',
  }
  const failures = []
  async function check(id, label, expected = label) {
    const text = page.locator('.diagram text, .diagram foreignObject').filter({ hasText: label }).first()
    await text.scrollIntoViewIfNeeded({timeout:1500})
    const box = await text.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const selected = await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))
    if (!selected.toLowerCase().includes(expected.toLowerCase())) failures.push([id,label,selected])
  }
  for (const { id, code } of samples) {
    if (!labels[id]) continue
    try {
      await load(code)
      await check(id, labels[id])
    } catch (e) { failures.push([id, e.message.slice(0,90)]) }
    console.log(id, failures.at(-1)?.[0] === id ? failures.at(-1) : 'OK')
  }
  await load('erDiagram\n  CUSTOMER {\n    int id PK\n  }\n  REGISTER {\n    int id FK\n    string password\n  }')
  await check('row', 'password', 'string password')
  await check('key', 'FK', 'int id FK')
  await load('# 多图\n~~~mermaid\nflowchart TD\nA[重复] --> B\n~~~\n~~~mermaid\nflowchart LR\nX[重复] -->|完成| Y[确认]\n~~~')
  await page.locator('.thumbnail-list li[data-index="1"] button').first().click()
  await page.locator('.diagram').getByText('确认', { exact: true }).first().waitFor()
  await check('second block', '重复', 'X[重复]')
  await check('edge', '完成', '|完成|')
  assert.deepEqual(failures, [])
})
