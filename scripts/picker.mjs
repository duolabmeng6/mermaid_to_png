// Exercise the same custom controls as a user, including real popup positioning.
export async function pick(control, value) {
  await control.click()
  const list = control.locator('..').getByRole('listbox')
  await list.locator('[role=option][data-value="' + value + '"]').click()
  await list.waitFor({ state: 'detached' })
}

export async function choices(control) {
  await control.click()
  const list = control.locator('..').getByRole('listbox')
  await list.waitFor()
  const values = await list.getByRole('option').evaluateAll(items => items.map(item => item.dataset.value))
  await control.press('Escape')
  return values
}
