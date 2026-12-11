import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'

async function stored(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cherished-game'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    const names = ['runs', 'drafts', 'commands'], tx = db.transaction(names, 'readonly')
    const rows = await Promise.all(names.map(name => new Promise(resolve => { const request = tx.objectStore(name).getAll(); request.onsuccess = () => resolve(request.result) })))
    db.close(); return rows
  })
}
test('实际WORLD只读预览、多轮切换、原文分区与刷新不发送', async ({ page }, info) => {
  const remote: string[] = []
  page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:4173') && /^https?:/.test(request.url())) remote.push(request.url()) })
  await openNewGame(page); await page.getByLabel('家长姓名', { exact: true }).fill('林'); await createAndEnterMonth(page); await expect(page.getByTestId('money')).toHaveText('金币 3000')
  const before = await stored(page)
  await page.getByRole('button', { name: '设置', exact: true }).click(); await page.getByText('请求上下文检查', { exact: true }).click()
  const region = page.getByRole('region', { name: '请求上下文检查' })
  await region.getByRole('button', { name: '从已保存进度预览' }).click(); await expect(region.getByRole('status')).toContainText('预览第 1 轮，选入 6 块')
  const tools = async () => JSON.parse((await region.locator('pre').filter({ hasText: '<tool_definition>' }).textContent())!.match(/<tool_definition>\s*([\s\S]+?)\s*<\/tool_definition>/)![1]!).map((t: { name: string }) => t.name)
  expect(await tools()).toEqual(['read_history', 'search_history', 'query_data'])
  await expect(region.getByText(/预计输入.*本地基线，未校准/)).toBeVisible()
  await region.getByLabel('本轮玩家原文（仅供预览）').fill('乔斯琳，我们去风车广场吧。')
  await region.getByRole('button', { name: '继续下一预览轮' }).click(); await expect(region.getByRole('status')).toContainText('预览第 2 轮')
  await region.getByText('WORLD 选入顺序与原因', { exact: true }).click()
  await expect(region.locator('li').filter({ hasText: 'character_jocelyn_carter' })).toContainText('本轮命中')
  await region.getByText('userPrelude · 用户指南与实际 WORLD 正文', { exact: true }).click()
  const body = region.locator('details').filter({ hasText: 'userPrelude · 用户指南与实际 WORLD 正文' }).locator('pre')
  await expect(body).toContainText('纯真、好奇、活泼开朗、没有小心思但有点自私。'); await expect(body).toContainText('体术: 0·未入门'); await expect(body).toContainText('<character_jocelyn_carter>')
  await expect(body).not.toContainText('{{'); await expect(body).not.toContainText('priority=')
  await region.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('12-world-preview.png') })
  await page.locator('.panel').evaluate(panel => { panel.scrollTop = panel.scrollHeight }); await page.screenshot({ path: info.outputPath('12-world-rendered.png') })
  await region.getByText('userPrelude · 用户指南与实际 WORLD 正文', { exact: true }).click()
  await region.getByLabel('预览任务').selectOption('settlement'); await region.getByRole('button', { name: '从已保存进度预览' }).click(); await expect(region.getByRole('status')).toContainText('结算'); expect(await tools()).toEqual(['read_history', 'search_history', 'query_data', 'submit_draft'])
  await region.getByLabel('预览任务').selectOption('clothing'); await region.getByRole('button', { name: '从已保存进度预览' }).click(); await expect(region.getByRole('status')).toContainText('服装预览第 1 轮')
  expect(await tools()).toEqual([])
  await page.setViewportSize({ width: 844, height: 390 }); await region.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('12-context-landscape.png') })
  expect(await stored(page)).toEqual(before)
  await page.reload(); await expect(page.getByTestId('money')).toHaveText('金币 3000'); expect(await stored(page)).toEqual(before); expect(remote).toEqual([])
})
