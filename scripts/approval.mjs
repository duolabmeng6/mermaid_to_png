import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

// Draw from the welcome screen without a template, source input or manual zoom.
await studio(async ({ page, button, inline }) => {
  const step = name => page.locator('.diagram g.is-node-editable').filter({ hasText: new RegExp('^' + name + '$') })
  const add = async (action, name) => {
    await button(action).click()
    await inline.fill(name)
    await inline.press('Enter')
    await step(name).waitFor()
  }
  await button('画流程图').click()
  await page.getByLabel('第一个节点名称').fill('发起差旅报销')
  await button('开始绘图').click()
  await add('下一步', '主管审批')
  await add('添加判断', '通过吗？')
  await button('生成是/否').click()
  await step('驳回').waitFor()
  await step('通过吗？').and(page.locator(':focus')).waitFor()
  const stage = await page.locator('.preview-stage').boundingBox()
  for (const name of ['通过吗？', '通过', '驳回']) {
    const box = await step(name).boundingBox()
    assert.ok(box.x >= stage.x && box.x + box.width <= stage.x + stage.width &&
      box.y >= stage.y && box.y + box.height <= stage.y + stage.height,
      name + ' outside the viewport ' + JSON.stringify({ stage, box }))
  }
})
