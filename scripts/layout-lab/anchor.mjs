import {pick} from '../picker.mjs'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {studio} from '../studio.mjs'

await studio(async ({page, editor, node, inline, load, ready}) => {
  await page.setViewportSize({width:3840,height:2160})
  const source = JSON.parse(await readFile('scripts/layout-lab/f4.json','utf8'))[4]
  await load(source)
  const zoom = page.getByLabel('预览缩放',{exact:true})
  await pick(zoom,'1.25')
  await page.getByRole("button", {name:"全屏预览",exact:true}).click()
  await page.getByRole("button", {name:"退出全屏",exact:true}).waitFor()
  await pick(zoom,'lock')
  const center = () => node('N12').evaluate(el => {
    const box = el.getBoundingClientRect()
    return [box.left+box.width/2,box.top+box.height/2]
  })
  await node('N12').evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}))
  const frame = () => page.evaluate(() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  await frame()
  const movement = [], typing = []
  for (let i=0; i<10; i++) {
    await node('N12').click()
    await frame()
    const before = await center()
    await page.keyboard.press('Tab')
    await inline.waitFor()
    const during = await center()
    typing.push(Math.round(Math.hypot(during[0]-before[0],during[1]-before[1])*10)/10)
    const box = await inline.boundingBox()
    const stage = await page.locator('.preview-stage').boundingBox()
    assert.ok(box.x >= stage.x && box.y >= stage.y && box.x+box.width <= stage.x+stage.width && box.y+box.height <= stage.y+stage.height)
    await inline.fill('子'+i)
    await inline.press('Enter')
    await ready()
    await frame()
    const after = await center()
    movement.push(Math.round(Math.hypot(after[0]-before[0],after[1]-before[1])*10)/10)
  }
  console.log('F4-05',movement,typing)
  assert.ok([...movement,...typing].every(delta => delta <= 8))
  await page.mouse.move(300,4)
  await page.getByRole('button',{name:'退出全屏',exact:true}).click()
  await page.getByText('已锁定',{exact:true}).waitFor()
  const final = await editor.inputValue()
  await page.getByTitle('撤销（Cmd/Ctrl+Z）').click()
  await ready()
  assert.notEqual(await editor.inputValue(), final)
  await page.getByTitle('重做（Cmd/Ctrl+Shift+Z）').click()
  await ready()
  assert.equal(await editor.inputValue(), final)
  await node('N12').click()
  await page.keyboard.press('Tab')
  await inline.waitFor()
  await inline.press('Escape')
  await ready()
  assert.equal(await editor.inputValue(), final)
  await page.getByRole('button',{name:'重新适应窗口'}).click()
  assert.equal(await zoom.getAttribute('value'),'fit')
})
