import {studio} from './studio.mjs'
import { pick } from './picker.mjs'
import assert from 'node:assert/strict'
await studio(async({page,load,ready,button,editor})=>{
await load('flowchart TD\n A[审查] --> B[付款]')
const edge=page.locator('.diagram path.edge-hit-area').first()
const hover=async()=>{const pt=await edge.evaluate(e=>{const {x,y}=e.getPointAtLength(e.getTotalLength()/2).matrixTransform(e.getScreenCTM());return [x,y]});await page.mouse.move(...pt)}
await hover()
await button('文字').click()
await button('通过').click()
await ready()
await page.mouse.move(10,10)
await hover()
await button('＋ 插入步骤').click()
const f=page.getByLabel('步骤名称',{exact:true})
await f.fill('核对');await f.press('Enter');await ready()
assert.match(await editor.inputValue(),/核对/)
})


await studio(async({page,load,ready,editor,button})=>{
await load('flowchart TD\n A[审查] --> B[付款]')
for(const [preset,color] of [['通过','#15803d'],['驳回','#dc2626'],['返回 · 虚线','#7c3aed']]){
await page.locator('.diagram path.edge-hit-area').first().press('Shift+F10')
await page.getByRole('menuitem').filter({hasText:'连线外观'}).click()
await button(preset).click()
await button('应用外观').click()
await page.getByRole('dialog',{name:'连线外观'}).waitFor({state:'hidden'})
await ready()
assert.ok((await editor.inputValue()).includes(color))
}
assert.ok((await editor.inputValue()).includes('-.->'))
})

await studio(async ({ page, load, ready, editor, button, shot }) => {
  const source = 'flowchart TD\n A[主管审批] -->|同意报销| B[财务打款]'
  const path = page.locator('.diagram .is-edge-editable').first()
  const dialog = page.getByRole('dialog', { name: '连线外观' })
  const stroke = locator => locator.evaluate(el => {
    const style = getComputedStyle(el)
    return [style.stroke, style.strokeWidth, style.strokeDasharray !== 'none']
  })
  const preview = dialog.getByRole('img', { name: /连线预览/ })
  const open = async () => {
    await page.locator('.diagram path.edge-hit-area').first().press('Shift+F10')
    await page.getByRole('menuitem', { name: '连线外观' }).click()
  }
  for (const [which, arrow, rule] of [
    ['虚线', '双向', ''], ['粗线', '无箭头', ''], ['实线', '单向', ''],
    ['虚线', '双向', '\n linkStyle 0 stroke:#19765a,stroke-width:4px'],
  ]) {
    await load(source + rule)
    await open()
    await button(which).click()
    await button(arrow).click()
    await preview.waitFor({ timeout: 2500 })
    assert.match(await preview.getAttribute('aria-label'), new RegExp(which + '.*' + arrow))
    const expected = await stroke(preview.locator('line'))
    const heads = { 双向: 2, 单向: 1, 无箭头: 0 }[arrow]
    assert.equal(await preview.locator('path').count(), heads)
    if (rule) await shot('edge-preview')
    await button('应用外观').click()
    await dialog.waitFor({ state: 'hidden' })
    await ready()
    assert.deepEqual(await stroke(path), expected)
    assert.equal(await page.locator('.diagram g.edge .marker').count(), heads)
    if (which !== '实线') assert.doesNotMatch(await editor.inputValue(), /mermaid-studio:edge-paint/)
  }
  await load(source)
  await pick(page.getByRole('combobox', { name: '图表主题' }), 'dark')
  await ready()
  await open()
  await button('双向').click()
  const backdrop = el => getComputedStyle(el).backgroundColor
  assert.equal(await preview.evaluate(backdrop), await page.locator('.preview-stage').evaluate(backdrop))
  await dialog.locator('input[type=color]').fill('#10b981')
  await dialog.getByRole('slider').press('End')
  const customized = await stroke(preview.locator('line'))
  assert.deepEqual(customized, ['rgb(16, 185, 129)', '6px', false])
  await button('应用外观').click()
  await dialog.waitFor({ state: 'hidden' })
  await ready()
  assert.deepEqual(await stroke(path), customized)
  await page.locator('.diagram .is-edge-label-editable:focus').waitFor()
  const applied = await editor.inputValue()
  await open()
  await button('恢复原样').click()
  await dialog.waitFor({ state: 'hidden' })
  await ready()
  assert.equal(await editor.inputValue(), source.replace('-->', '<-->'))
  await page.keyboard.press('Control+z')
  await ready()
  assert.equal(await editor.inputValue(), applied)
})
