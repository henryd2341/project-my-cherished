import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
import { protocolEvents, sseText } from '../fixtures/ai-streams'

const snapshot = (page: Page) => page.evaluate(async () => {
  const { captureSave } = await import('/src/persistence/saves.ts' as string)
  const { readLatestRun } = await import('/src/persistence/repository.ts' as string)
  return captureSave((await readLatestRun()).runId)
})
test('18 主动整理、来源核对、应用后请求压缩、刷新及重生成失效', async ({ page }, info) => {
  let calls = 0, memoryCalls = 0
  const dialogueBodies: string[] = []
  await page.route('https://memory-fixture.invalid/**', async route => {
    calls++
    const body = route.request().postData()!, organizing = body.includes('你只整理上下文投影')
    if (organizing) memoryCalls++; else dialogueBodies.push(body)
    const text = organizing ? JSON.stringify({ ordinaryFacts: [], chatSummary: '未结算旧聊天：家长答应下月还书，女儿听到了。' }) : '好，我们记着这个约定。'
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses').map(event => event.type === 'response.output_text.delta' ? { ...event, delta: text } : event)) })
  })
  await openNewGame(page); await page.getByLabel('家长姓名', { exact: true }).fill('林')
  await createAndEnterMonth(page)
  await page.getByRole('button', { name: '设置', exact: true }).click(); await page.getByText('模型与连接设置', { exact: true }).click()
  await page.getByLabel('启用 AI', { exact: true }).check(); await page.getByRole('combobox', { name: '协议', exact: true }).selectOption('responses')
  await page.getByLabel('完整请求地址').fill('https://memory-fixture.invalid/generate'); await page.getByLabel('模型 ID', { exact: true }).fill('fixture-model')
  await page.getByLabel('API 密钥', { exact: true }).fill('fixture-secret'); await page.getByRole('button', { name: '保存模型设置' }).click()
  await expect(page.getByRole('status')).toContainText('没有发送请求'); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '本月安排', exact: true }).click(); await page.getByLabel('教育方针').selectOption('considerate'); await page.getByRole('button', { name: '确认本月方针' }).click()
  await page.getByRole('button', { name: '本月逃课', exact: true }).click(); await expect(page.getByRole('heading', { name: '本月安排已完成' })).toBeVisible(); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '与女儿交流', exact: true }).click(); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  for (const input of ['我答应下月还书。旧细节紫色风筝。', '今天的云像什么？']) {
    await page.getByLabel('你的话', { exact: true }).fill(input); await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('完整回复已保存')
  }
  const before = await snapshot(page)
  await page.getByText('更多对话选项', { exact: true }).click()
  await page.getByText('整理长期记忆与旧聊天', { exact: true }).click()
  await expect(page.getByText(/主动调用.*可能产生 API 费用/)).toBeVisible()
  await page.getByRole('button', { name: '调用模型，生成整理预览' }).click()
  await expect(page.getByRole('heading', { name: '整理预览 · 尚未应用' })).toBeVisible()
  expect((await snapshot(page)).draft.compression).toBeUndefined(); expect(memoryCalls).toBe(1)
  await expect(page.getByRole('button', { name: '应用整理，不改事实' })).toBeDisabled()
  await page.getByText('核对覆盖的原文与消息 ID', { exact: true }).click()
  await expect(page.getByRole('region', { name: '记忆整理预览' })).toContainText(before.draft.messages[0].id)
  await page.getByLabel('已核对：没有遗漏仍有效的约定、信息差或人物依据，压缩没有新增经历。').check()
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.getByRole('region', { name: '记忆整理预览' }).screenshot({ path: info.outputPath('18-memory-preview.png') })
  await page.setViewportSize({ width: 844, height: 390 }); await page.getByRole('button', { name: '应用整理，不改事实' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('18-memory-landscape.png') })
  await page.getByRole('button', { name: '应用整理，不改事实' }).click()
  await expect(page.getByText('上下文整理已保存；正式事实、原文与数值未改动。')).toBeVisible()
  const applied = await snapshot(page)
  expect(applied.draft.messages).toEqual(before.draft.messages); expect(applied.run.daughter).toEqual(before.run.daughter)
  expect(applied.draft.compression.messageIds).toEqual(before.draft.messages.slice(0, 3).map((message: any) => message.id))
  await page.setViewportSize({ width: 1440, height: 900 }); await page.reload()
  await page.getByRole('button', { name: '继续未结算交流', exact: true }).click(); expect(calls).toBe(3)
  await page.getByLabel('你的话', { exact: true }).fill('接着聊云朵。'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  expect(dialogueBodies.at(-1)).not.toContain('紫色风筝'); expect(dialogueBodies.at(-1)).toContain('家长答应下月还书')
  await page.getByText('更多对话选项', { exact: true }).click()
  await page.getByRole('button', { name: '重生成最新回复' }).click(); await expect(page.getByRole('status')).toContainText('新回复已保存')
  expect((await snapshot(page)).draft.compression).toBeUndefined(); expect(memoryCalls).toBe(1)
})
