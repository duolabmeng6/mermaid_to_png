import { zipSync, strToU8 } from 'fflate'
import { studio } from './studio.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// The browser reads a minimal workbook with real XML and deflate, never a user profile.
const xlsx = (manifest = '', sheet) => Buffer.from(zipSync({
  'xl/workbook.xml': strToU8(manifest + '<workbook xmlns:r="urn:rel"><sheet name="填表说明" r:id="a"/><sheet name="报销审批" r:id="b"/><sheet name="保密" state="veryHidden" r:id="c"/></workbook>'),
  'xl/_rels/workbook.xml.rels': strToU8('<Relationships>' + ['a','b','c'].map((id, i) =>
    '<Relationship Id="' + id + '" Type="urn:sheet/worksheet" Target="' + (i ? '/xl/' : '') + 'worksheets/sheet' + i + '.xml"/>').join('') + '</Relationships>'),
  'xl/sharedStrings.xml': strToU8('<sst><si><r><t>主管</t></r><r><t>审批</t></r></si><si><t>提交报销</t></si></sst>'),
  'xl/worksheets/sheet0.xml': strToU8('<worksheet><row><c r="A1" t="inlineStr"><is><t>工作表仅作样例，选择报销审批</t></is></c></row></worksheet>'),
  'xl/worksheets/sheet1.xml': strToU8(sheet ?? '<worksheet>' + [
    ['编号', '步骤', '下一步', '条件'], [1, '提交报销', '主管审批'], [2, '主管审批', '财务打款', '通过'],
    [3, '主管审批', '补充材料', '驳回'], [4, '补充材料', '主管审批', '重新提交'],
  ].map((row, i) => '<row>' + row.map((v, j) => {
    const shared = ['主管审批', '提交报销'].indexOf(v)
    return shared >= 0 ? '<c r="' + 'ABCD'[j] + (i+1) + '" t="s"><v>' + shared + '</v></c>'
      : '<c t="str">' + (i === 2 && j === 3 ? '<f>external()</f>' : '') + '<v>' + v + '</v></c>'
  }).join('') + '</row>').join('') + '<row hidden="1"><c t="str"><v>忽略隐藏行</v></c></row></worksheet>'),
}))

await studio(async ({ page, button, editor, ready, shot }) => {
  const requests = []
  await page.route('https://example.invalid/**', route => { requests.push(route.request().url()); route.abort() })
  await button('管理文档').click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('导入单份文档').click()])
  const file = { name: '审批.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  await chooser.setFiles({ ...file, buffer: process.env.TEST_XLSX ? await readFile(process.env.TEST_XLSX) : xlsx() })
  const dialog = page.getByRole('dialog', { name: '表格转流程图' })
  const sheets = dialog.getByRole('combobox', { name: '选择工作表' })
  await dialog.getByText('推荐工作表').waitFor()
  assert.match(await sheets.textContent(), /报销审批/)
  await dialog.getByText(/4 个节点 · 4 条连线/).waitFor()
  await sheets.click()
  assert.equal(await page.getByRole('option').count(), 2)
  await page.getByRole('option', { name: /说明/ }).click()
  await dialog.getByText(/这看起来是说明页/).waitFor()
  assert.equal(await dialog.locator('.paper > svg').count(), 0)
  await shot('table-instructions')
  await sheets.click()
  await page.getByRole('option', { name: '报销审批' }).click()
  await dialog.locator('.paper > svg').waitFor()
  await dialog.getByText(/4 个节点 · 4 条连线/).waitFor()
  await shot('table-xlsx')
  await button('转为文字编辑').click()
  assert.ok(await dialog.getByLabel('表格内容').isEditable())
  await button('新建本地文档').click()
  await dialog.waitFor({ state: 'hidden' })
  await ready()
  const before = await editor.inputValue()
  const documents = await page.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')).documents)
  assert.equal(documents.length, 1)
  assert.equal(documents[0].code, before)
  assert.match(before, /主管审批/)
  assert.doesNotMatch(before, /external|编号|隐藏行/)
  await button('新建文档').click()
  await button('表格转流程图').click()
  const pick = async xml => {
    await dialog.locator('input[type=file]').setInputFiles({ ...file, buffer: xlsx('', xml) })
  }
  // Real column references, sparse row numbers, a hidden formula, a cover
  // title and two conditional rows sharing an explicitly merged step.
  const merged = `<worksheet>
    <cols><col min="2" max="3" hidden="true" /></cols>
    <row r="1"><c r="A1" t="str"><v>报销审批说明</v></c></row>
    <row r="3"><c r="A3" t="str"><v>步骤</v></c><c r="B3" t="str"><v>内部列</v></c><c r="C3"><f>unused()</f></c><c r="D3" t="str"><v>下一步</v></c><c r="E3" t="str"><v>条件</v></c></row>
    <row r="6"><c r="A6" t="s"><v>1</v></c><c r="D6" t="s"><v>0</v></c></row>
    <row r="8"><c t="s"><v>0</v></c><c r="D8" t="str"><v>财务打款</v></c><c r="E8" t="str"><v>通过</v></c></row>
    <row><c r="D9" t="str"><v>补充材料</v></c><c r="E9" t="str"><v>驳回</v></c></row>
    <row r="10" hidden="1"><c r="A10" t="str"><v>隐藏审批</v></c></row>
    <row r="12"><c r="A12" t="str"><v>补充材料</v></c><c r="D12" t="s"><v>0</v></c></row>
    <mergeCells><mergeCell ref="A1:E1"/><mergeCell ref="A8:A9"/><mergeCell ref="A10:A12"/></mergeCells>
  </worksheet>`
  await pick(merged)
  await dialog.getByText(/4 个节点 · 4 条连线/).waitFor()
  assert.match(await sheets.textContent(), /报销审批/)
  assert.equal(await dialog.getByLabel('表格内容').inputValue(),
    '步骤\t下一步\t条件\n提交报销\t主管审批\n主管审批\t财务打款\t通过\n主管审批\t补充材料\t驳回\n补充材料\t主管审批')
  await shot('xlsx-merged')
  await pick(merged.replace('<mergeCell ref="A8:A9"/>', ''))
  await sheets.click()
  await page.getByRole('option', { name: '报销审批' }).click()
  await dialog.getByRole('alert').filter({ hasText: '缺少步骤名称' }).waitFor()
  assert.equal(await dialog.locator('.paper > svg').count(), 0)
  await dialog.locator('input[type=file]').setInputFiles({ ...file, buffer: xlsx('<!DOCTYPE evil SYSTEM "https://example.invalid/file.dtd">') })
  await dialog.getByRole('alert').filter({ hasText: '外部声明' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await editor.inputValue(), before)
  assert.deepEqual(requests, [])
  console.log('Excel · local workbook, pick visible sheet, shared text, cached results, reject external XML OK')
})
