import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
import { protocolEvents, queryEvents, sseText } from '../fixtures/ai-streams'

async function ready(page: Page, work: boolean) {
  await openNewGame(page); await page.getByLabel('家长姓名', { exact: true }).fill('林')
  await createAndEnterMonth(page)
  await page.getByRole('button', { name: '设置', exact: true }).click(); await page.getByText('模型与连接设置', { exact: true }).click()
  await page.getByLabel('启用 AI', { exact: true }).check(); await page.getByRole('combobox', { name: '协议', exact: true }).selectOption('responses')
  await page.getByLabel('完整请求地址').fill('https://activity-fixture.invalid/model'); await page.getByLabel('模型 ID', { exact: true }).fill('fixture')
  await page.getByLabel('API 密钥', { exact: true }).fill('fixture-secret'); await page.getByRole('button', { name: '保存模型设置' }).click()
  await expect(page.getByRole('status')).toContainText('没有发送请求'); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '本月安排', exact: true }).click(); await page.getByLabel('教育方针').selectOption('considerate')
  await page.getByRole('button', { name: '确认本月方针' }).click(); await page.getByRole('button', { name: '本月逃课', exact: true }).click()
  await expect(page.getByRole('heading', { name: '本月安排已完成' })).toBeVisible(); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '地图', exact: true }).click()
  await page.getByRole('button', { name: work ? '米莉斯大集市' : '郊外米莉斯河岸', exact: true }).click()
  await page.getByRole('button', { name: work ? '选择摊位帮工' : '选择河岸探索', exact: true }).click()
  await page.getByRole('button', { name: work ? 'AI 工作：摊位帮工' : 'AI 探索 · 预占 2 点', exact: true }).click()
}
async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { captureSave } = await import('/src/persistence/saves.ts' as string), { readLatestRun } = await import('/src/persistence/repository.ts' as string)
    return captureSave((await readLatestRun()).runId)
  })
}
for (const work of [true, false]) test(`16 ${work ? '工作' : '探索'} 实际AI纠错、预览、刷新、人工确认与历史`, async ({ page }, info) => {
  let calls = 0
  await page.route('https://activity-fixture.invalid/**', async route => {
    calls++
    if (calls === 2 || calls === 3) {
      const id = (await snapshot(page)).draft.messages[1].modelNo
      const patches: unknown[] = [{ op: 'replace', path: '/summary', value: work ? '女儿逐项核对并整理了摊位货物。' : '女儿观察了河岸植物，没有带走物品。' }]
      if (calls === 2 && !work) patches.push({ op: 'add', path: '/jobPay', value: { amount: 200, sourceMessageIds: [id] } })
      if (calls === 3) {
        if (work) patches.push({ op: 'add', path: '/jobPay', value: { amount: 999, sourceMessageIds: [id] } }, { op: 'add', path: '/deltas/state/stress', value: { delta: -10, sourceMessageIds: [id] } })
        else patches.push({ op: 'add', path: '/deltas/abilities/perception', value: { delta: 99, sourceMessageIds: [id] } })
      }
      await route.fulfill({ contentType: 'text/event-stream', body: sseText(queryEvents('responses', [{ id: 'same-call', name: 'submit_draft', arguments: JSON.stringify({ patches }) }])) })
    } else await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses')).replaceAll('测试', work ? '你把标签核对完，再把散落的货物归好，完成了这段帮工。' : '你在步道上比较叶形和叶脉，离开时植物仍长在原处。') })
  })
  await ready(page, work)
  const opening = (await snapshot(page)).draft.messages[0]
  expect(opening).toMatchObject({ role: 'assistant', speakerId: 'narrator' })
  expect(opening.text).toContain(work ? '150–250 币' : '城郊的米莉斯河岸')
  await expect(page.getByRole('region', { name: '对话流' })).toContainText(opening.text)
  await expect(page.getByRole('button', { name: '结束对话，生成结算预览' })).toBeDisabled()
  expect(calls).toBe(0)
  await page.getByLabel('你的话', { exact: true }).fill(work ? '我要先核对标签，再整理货物。' : '我想仔细观察植物，不摘下叶子。')
  await page.getByRole('button', { name: '发送', exact: true }).click(); await expect(page.getByRole('status')).toContainText('完整回复已保存')
  const before = await snapshot(page)
  const first = before.draft.context.requests[0].activation
  expect(first.triggerWindow.previousAssistantMessageId).toBe(opening.id)
  expect(first.selectedBlockIds).toContain(work ? 'region_south_district' : 'region_outskirts')
  await page.getByRole('button', { name: '结束对话，生成结算预览' }).click()
  await expect(page.getByRole('heading', { name: '结算预览 · 尚未生效' })).toBeVisible()
  expect(calls).toBe(4); expect((await snapshot(page)).run.actionPoints).toBe(6)
  await expect(page.getByRole('region', { name: '探索分支' })).toHaveCount(0)
  if (work) {
    await expect(page.getByText('金币：3000 → 3250（工资 +250）', { exact: true })).toBeVisible()
    await expect(page.getByText('工作压力固定 +5（覆盖提议 -10）：0 → 5（实际 +5）。', { exact: true })).toBeVisible()
  } else await expect(page.getByText('感知：20 → 22', { exact: false })).toBeVisible()
  await page.getByText('核对变化依据（1 条原文）').click()
  await page.getByRole('region', { name: '结算预览' }).screenshot({ path: info.outputPath(`16-${work ? 'work' : 'exploration'}-preview.png`) })
  await page.reload(); await page.getByRole('button', { name: work ? '继续未结算工作' : '继续未结算探索', exact: true }).click()
  expect(calls).toBe(4); await page.setViewportSize({ width: 844, height: 390 })
  const confirm = page.getByRole('button', { name: `确认结算 · 消耗 ${work ? 1 : 2} 行动点` })
  await confirm.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath(`16-${work ? 'work' : 'exploration'}-landscape.png`) }); await confirm.click()
  await expect(page.getByRole('status')).toContainText(work ? '工作已保存' : '探索已保存')
  const after = await snapshot(page)
  expect(after.run.actionPoints).toBe(work ? 5 : 4); expect(after.run.money).toBe(work ? 3250 : 3000)
  expect(after.run.explorationCursor).toBe(work ? 0 : 1); expect(after.run.daughter.stress).toBe(work ? 5 : 0)
  expect(after.history.find((r: any) => r.kind === 'interaction').messages).toEqual(before.draft.messages)
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: '经历档案', exact: true }).click()
  await expect(page.getByRole('heading', { name: work ? '第 1 月 · 摊位帮工' : '第 1 月 · 河岸探索', exact: true })).toBeVisible()
  await page.getByText('展开完整对话', { exact: true }).click()
  await expect(page.getByText(work ? '我要先核对标签，再整理货物。' : '我想仔细观察植物，不摘下叶子。', { exact: true })).toBeVisible()
})
for (const work of [true, false]) test(`16 ${work ? '工作' : '探索'} 固定回退保留正确入口且不记AI原文`, async ({ page }) => {
  await page.route('https://activity-fixture.invalid/**', route => route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses')).replaceAll('测试', '这段AI原文稍后将被替换。') }))
  await ready(page, work); await page.getByLabel('你的话', { exact: true }).fill('先试试自由行动。'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  await page.getByRole('button', { name: '转固定经过', exact: true }).click(); await page.getByRole('button', { name: '确认替换为固定经过', exact: true }).click()
  await expect(page.getByRole('region', { name: 'AI 对话', exact: true })).toHaveCount(0)
  await expect(page.getByText('这段AI原文稍后将被替换。', { exact: true })).toHaveCount(0)
  if (!work) { await expect(page.getByRole('region', { name: '探索分支' })).toBeVisible(); await page.getByRole('button', { name: '仔细观察 · 感知 +1', exact: true }).click() }
  await page.getByRole('button', { name: `结束${work ? '工作' : '探索'}，查看结算预览`, exact: true }).click()
  await page.getByRole('button', { name: `确认结算 · 消耗 ${work ? 1 : 2} 行动点` }).click()
  await expect(page.getByRole('status')).toContainText(work ? '工作已保存' : '探索已保存')
  const after = await snapshot(page)
  expect(after.run.money).toBe(work ? 3200 : 3000); expect(after.run.daughter.abilities.perception).toBe(work ? 20 : 21)
  expect(JSON.stringify(after.history)).not.toContain('这段AI原文稍后将被替换。')
})
