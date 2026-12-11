import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
import { protocolEvents, sseText, type Protocol } from '../fixtures/ai-streams'

async function openSettings(page: Page) {
  await openNewGame(page)
  await page.getByLabel('家长姓名', { exact: true }).fill('测试家长')
  await createAndEnterMonth(page)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByText('模型与连接设置', { exact: true }).click()
  await expect(page.getByLabel('启用 AI', { exact: true })).toBeEnabled()
}
async function fillModel(page: Page, protocol: Protocol = 'chat-completions') {
  await page.getByLabel('启用 AI', { exact: true }).check()
  await page.getByRole('combobox', { name: '协议', exact: true }).selectOption(protocol)
  await page.getByLabel('完整请求地址').fill('https://protocol-fixture.invalid/exact-endpoint')
  await page.getByLabel('模型 ID', { exact: true }).fill('exact-fixture-model')
  await page.getByLabel('API 密钥', { exact: true }).fill('not-a-real-secret')
}

test('设置保存不联网，独立库不污染游戏，密钥清除且恢复关闭状态', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1')) requests.push(request.url()) })
  await openSettings(page)
  await fillModel(page)
  await page.getByRole('button', { name: '保存模型设置' }).click()
  await expect(page.getByRole('status')).toContainText('没有发送请求')
  await page.getByRole('combobox', { name: '配置组', exact: true }).selectOption('clothing')
  await expect(page.getByText('使用对话组的完整协议、地址、模型和密钥。自定义失败时不会自动改用其他组。')).toBeVisible()
  await page.getByRole('combobox', { name: '配置方式', exact: true }).selectOption('custom')
  await page.getByRole('button', { name: '保存模型设置' }).click()
  await expect(page.getByRole('alert')).toContainText('AI_CONFIG_INVALID')
  await page.getByText('预设地址与密钥管理', { exact: true }).click()
  await page.getByRole('button', { name: '重新读取模型设置' }).click()
  await page.getByRole('combobox', { name: '配置组', exact: true }).selectOption('dialogue')
  await expect(page.getByLabel('API 密钥', { exact: true })).toHaveValue('not-a-real-secret')
  expect(requests).toEqual([])
  const serializedGame = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open('cherished-game'); r.onsuccess = () => resolve(r.result) })
    const tx = db.transaction([...db.objectStoreNames], 'readonly')
    const rows = await Promise.all([...db.objectStoreNames].map(name => new Promise(resolve => { const r = tx.objectStore(name).getAll(); r.onsuccess = () => resolve(r.result) })))
    db.close(); return JSON.stringify(rows)
  })
  expect(serializedGame).not.toContain('not-a-real-secret')
  await page.getByRole('button', { name: '清除所有 API 密钥' }).click()
  await expect(page.getByLabel('API 密钥', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('启用 AI', { exact: true })).not.toBeChecked()
  await page.reload()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByText('模型与连接设置', { exact: true }).click()
  await expect(page.getByLabel('API 密钥', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('启用 AI', { exact: true })).not.toBeChecked()
})

for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) {
  test(`${protocol} 浏览器SDK探针只在确认后发一次、显示回复与用量`, async ({ page }, info) => {
    let calls = 0
    await page.route('https://protocol-fixture.invalid/**', async route => {
      calls++
      expect(route.request().url()).toBe('https://protocol-fixture.invalid/exact-endpoint')
      const body = route.request().postDataJSON()
      expect(body.model).toBe('exact-fixture-model')
      expect(JSON.stringify(body)).not.toContain('测试家长')
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sseText(protocolEvents(protocol)) })
    })
    await openSettings(page)
    await fillModel(page, protocol)
    await page.getByRole('button', { name: '测试连接', exact: true }).click()
    await expect(page.getByRole('button', { name: '发送一次连接测试' })).toBeDisabled()
    expect(calls).toBe(0)
    await page.getByLabel('我确认目标与费用，发送一次测试请求').check()
    await page.getByRole('button', { name: '发送一次连接测试' }).click()
    await expect(page.getByRole('status')).toContainText('测试正常结束')
    await expect(page.getByLabel('测试回复')).toHaveText('测试')
    await expect(page.getByText('输入 5 · 输出 2 · 总计 7 tokens')).toBeVisible()
    expect(calls).toBe(1)
    if (protocol === 'responses') {
      await page.getByText('输入 5 · 输出 2 · 总计 7 tokens').scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath('02-ai-settings.png') })
      await page.setViewportSize({ width: 844, height: 390 })
      await page.getByText('输入 5 · 输出 2 · 总计 7 tokens').scrollIntoViewIfNeeded()
      expect(await page.getByRole('dialog').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
      await page.screenshot({ path: info.outputPath('02-ai-settings-landscape.png') })
    }
    await page.getByLabel('模型 ID', { exact: true }).fill('different-model')
    await expect(page.getByLabel('我确认目标与费用，发送一次测试请求')).not.toBeChecked()
  })
}

test('保存等待期间关闭面板不会在保存完成后发出请求', async ({ page }) => {
  let calls = 0
  await page.route('https://protocol-fixture.invalid/**', async route => { calls++; await route.abort() })
  await openSettings(page); await fillModel(page)
  await page.getByRole('button', { name: '测试连接', exact: true }).click()
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open('cherished-settings'); r.onsuccess = () => resolve(r.result) })
    const tx = db.transaction('settings', 'readwrite')
    let hold = true
    ;(window as unknown as { releaseSettings: () => void }).releaseSettings = () => { hold = false }
    const keepAlive = () => { const r = tx.objectStore('settings').get('ai'); r.onsuccess = () => { if (hold) keepAlive() } }
    keepAlive(); tx.oncomplete = () => db.close()
  })
  await page.getByLabel('我确认目标与费用，发送一次测试请求').check()
  await page.getByRole('button', { name: '发送一次连接测试' }).click()
  await expect(page.getByRole('button', { name: '停止连接测试' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await page.evaluate(() => (window as unknown as { releaseSettings: () => void }).releaseSettings())
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByText('模型与连接设置', { exact: true }).click()
  await expect(page.getByLabel('API 密钥', { exact: true })).toHaveValue('not-a-real-secret')
  await page.waitForTimeout(200)
  expect(calls).toBe(0)
})

test('停止及关闭面板取消在途请求，不隐式重试；错误信息不回显密钥', async ({ page }) => {
  let calls = 0
  let release: (() => void) | undefined
  await page.route('https://protocol-fixture.invalid/**', async route => {
    calls++
    if (calls <= 2) await new Promise<void>(resolve => { release = resolve })
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { message: 'not-a-real-secret', type: 'authentication_error' } }) }).catch(() => {})
  })
  await openSettings(page); await fillModel(page)
  await page.getByRole('button', { name: '测试连接', exact: true }).click()
  await page.getByLabel('我确认目标与费用，发送一次测试请求').check()
  await page.getByRole('button', { name: '发送一次连接测试' }).click()
  await expect.poll(() => calls).toBe(1)
  await page.getByRole('button', { name: '停止连接测试' }).click()
  await expect(page.getByRole('alert')).toContainText('REQUEST_CANCELLED')
  release?.()
  await page.getByLabel('我确认目标与费用，发送一次测试请求').check()
  await page.getByRole('button', { name: '发送一次连接测试' }).click()
  await expect.poll(() => calls).toBe(2)
  await page.keyboard.press('Escape'); release?.()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByText('模型与连接设置', { exact: true }).click()
  await page.getByRole('button', { name: '测试连接', exact: true }).click()
  await page.getByLabel('我确认目标与费用，发送一次测试请求').check()
  await page.getByRole('button', { name: '发送一次连接测试' }).click()
  await expect(page.getByRole('alert')).toContainText('AI_AUTH')
  await expect(page.getByRole('alert')).not.toContainText('not-a-real-secret')
  expect(calls).toBe(3)
})
