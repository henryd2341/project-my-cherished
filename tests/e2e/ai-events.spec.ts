import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
import { npcNames } from '../../src/content/rules'
import type { Line } from '../../src/content/events'
import { protocolEvents, queryEvents, sseText } from '../fixtures/ai-streams'

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { captureSave } = await import('/src/persistence/saves.ts' as string), { readLatestRun } = await import('/src/persistence/repository.ts' as string)
    return captureSave((await readLatestRun()).runId)
  })
}
async function month(page: Page) {
  await page.getByRole('button', { name: '本月安排', exact: true }).click()
  await page.getByLabel('教育方针').selectOption('considerate'); await page.getByRole('button', { name: '确认本月方针' }).click()
  await page.getByRole('button', { name: '本月逃课', exact: true }).click()
  await expect(page.getByRole('heading', { name: '本月安排已完成' })).toBeVisible(); await page.keyboard.press('Escape')
}
const routes = [
  { chain: 'windmill', nodes: [
    { id: 'event_a1', title: '她把工具袋挪开了一点', choice: 'a1_dismantle', place: '皇家学院', input: '我没有等她同意就拆了小风车，接着停手，请她检查损伤。', check: '额外损伤：有' },
    { id: 'event_a2', title: '只给谁看', choice: 'a2_square', place: '皇家学院', input: '上次擅自拆动对不起。我想下次在广场安静角落试转，不招呼围观；你愿意吗？', check: '已明确同意' },
    { id: 'event_a3', title: '不用每次都转满一圈', choice: 'a3_intermittent', place: '河畔风车广场', input: '按约定不招呼围观，我们可以保留偶尔停顿，不强求完美。', check: '保留偶尔停顿' },
  ] },
  { chain: 'exchange', nodes: [
    { id: 'event_b1', title: '风车下的旧书摊', choice: 'b1_voluntary', place: '皇家学院', input: '只试办一次，三点结束。我负责登记同意和收尾，哈德森带书摆放三点走，贝雷妮丝说明书况；双方自愿即可交换，你们同意吗？', check: '三人约好周末去风车广场摆旧书摊' },
    { id: 'event_b2', title: '一本薄书，一本厚书', choice: 'b2_hold_hudson', place: '河畔风车广场', input: '仍用自愿规则，但我想强留哈德森继续帮忙，即使耽误他回家。', check: '害得他赶回酒馆晚了' },
    { id: 'event_b3', title: '周一清晨的石阶', choice: 'b3_stop', place: '皇家学院', input: '我听你们各自的意见。如果都不想再一起办，就友好停止；之前失约的问题也不会因此消失。', check: '不再一起摆摊' },
  ] },
]
for (const route of routes) test(`17 ${route.chain} 三个作者节点AI、纠错、刷新与确认；完整来源和实际边界`, async ({ page }, info) => {
  test.setTimeout(60000)
  await openNewGame(page); await page.getByLabel('家长姓名', { exact: true }).fill('林'); await createAndEnterMonth(page)
  await page.getByRole('button', { name: '设置', exact: true }).click(); await page.getByText('模型与连接设置', { exact: true }).click()
  await page.getByLabel('启用 AI', { exact: true }).check(); await page.getByRole('combobox', { name: '协议', exact: true }).selectOption('responses')
  await page.getByLabel('完整请求地址').fill('https://event-fixture.invalid/model'); await page.getByLabel('模型 ID', { exact: true }).fill('fixture')
  await page.getByLabel('API 密钥', { exact: true }).fill('fixture-secret'); await page.getByRole('button', { name: '保存模型设置' }).click()
  await expect(page.getByRole('status')).toContainText('没有发送请求'); await page.keyboard.press('Escape'); await month(page)
  let current = route.nodes[0]!, calls = 0
  await page.route('https://event-fixture.invalid/**', async request => {
    calls++
    const data = await snapshot(page)
    const option = await page.evaluate(async choice => {
      const { eventOptions } = await import('/src/content/events.ts' as string), { captureSave } = await import('/src/persistence/saves.ts' as string), { readLatestRun } = await import('/src/persistence/repository.ts' as string)
      const data = await captureSave((await readLatestRun()).runId)
      return eventOptions(data.run, data.draft.event.nodeId).find((o: any) => o.id === choice)
    }, current.choice)
    if (calls === 2 || calls === 3) {
      const patches: unknown[] = [{ op: 'replace', path: '/summary', value: option.summary }]
      if (calls === 3) patches.push({ op: 'add', path: '/eventOutcome', value: { outcome: option.outcome, sourceMessageIds: data.draft.messages.slice(1).map((m: any) => m.modelNo) } })
      await request.fulfill({ contentType: 'text/event-stream', body: sseText(queryEvents('responses', [{ id: 'same-call', name: 'submit_draft', arguments: JSON.stringify({ patches }) }])) })
    } else await request.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses').map(event => event.type === 'response.output_text.delta' ? { ...event, delta: option.lines.flatMap(([id, text]:Line) => id === 'daughter' || id === 'parent' ? [] : [id === 'narrator' ? text : npcNames[id]+'：'+text]).join('\n') } : event)) })
  })
  for (const [index, node] of route.nodes.entries()) {
    current = node; calls = 0
    await page.getByRole('button', { name: '地图', exact: true }).click(); await page.getByRole('button', { name: node.place, exact: true }).click()
    await page.getByRole('button', { name: `查看事件 · ${node.title}`, exact: true }).click(); await page.getByRole('button', { name: 'AI 事件 · 预占 1 点', exact: true }).click()
    await page.getByLabel('你的话', { exact: true }).fill(node.input); await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('完整回复已保存')
    const before = await snapshot(page)
    if(node.id==='event_b1'){
      const flow=page.getByRole('region',{name:'对话流'})
      await expect(flow.locator('.utterance:not(.player) .plaque')).toHaveText(['贝雷妮丝','哈德森'])
      await page.screenshot({path:info.outputPath('school-exchange.png')})
      await page.getByRole('button',{name:'查看原文'}).click()
      await expect(page.getByRole('region',{name:'对话原文'}).locator('li p').last()).toHaveText(before.draft.messages.at(-1).text)
      await page.getByRole('button',{name:'返回排版'}).click()
    }
    await page.getByRole('button', { name: '结束对话，生成结算预览' }).click(); await expect(page.getByRole('heading', { name: '结算预览 · 尚未生效' })).toBeVisible()
    expect(calls).toBe(4); await expect(page.getByRole('region', { name: '事件分支', exact: true })).toHaveCount(0)
    const preview = page.getByRole('region', { name: '结算预览', exact: true })
    await expect(preview).toContainText(route.chain === 'windmill' ? '总结收录：乔斯琳·卡特的羁绊经历。' : '总结收录：哈德森·坎贝尔的羁绊经历、贝雷妮丝·勒费弗尔的羁绊经历。')
    await expect(preview).not.toContainText('女儿的重要经历')
    await expect(page.getByRole('region', { name: '当前节点结果' })).toContainText(node.check)
    await expect(page.getByText('节点结果、完整对话与摘要仍会保存；没有额外事实提议。', { exact: true })).toBeVisible()
    expect((await snapshot(page)).run.chains).toEqual(before.run.chains)
    await page.getByText('核对变化依据（2 条原文）', { exact: true }).click()
    await page.setViewportSize({ width: 2200, height: 1440 })
    await page.getByRole('region', { name: '结算预览', exact: true }).screenshot({ path: info.outputPath(`17-${node.id}-preview.png`) })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.reload(); await page.getByRole('button', { name: '继续未结算事件', exact: true }).click(); expect(calls).toBe(4)
    if (index === 2) await page.setViewportSize({ width: 844, height: 390 })
    const confirm = page.getByRole('button', { name: '确认结算 · 消耗 1 行动点', exact: true })
    await confirm.scrollIntoViewIfNeeded()
    if (index === 2) await page.screenshot({ path: info.outputPath(`17-${route.chain}-landscape.png`) })
    await confirm.click(); await expect(page.getByRole('status')).toContainText('事件已保存')
    const after = await snapshot(page)
    expect(after.run.actionPoints).toBe(5); expect(after.run.chains[route.chain].submitted).toHaveLength(index + 1)
    expect(after.run.relationships).toEqual(before.run.relationships); expect(after.run.money).toBe(before.run.money)
    expect(after.history.find((r: any) => r.activityId === node.id).messages).toEqual(before.draft.messages)
    await page.keyboard.press('Escape')
    if (index < 2) {
      await page.getByRole('button', { name: '结束本月', exact: true }).click()
      await page.getByRole('button', { name: '确认结束本月', exact: true }).click(); await expect(page.getByRole('button', { name: '确认本月方针' })).toBeVisible()
      await page.keyboard.press('Escape'); await month(page)
    }
  }
  const final = await snapshot(page)
  expect(final.run.chains[route.chain].status).toBe('completed')
  if (route.chain === 'exchange') expect(final.run.chains.exchange.submitted[2].outcome.unresolved.hudson).toContain('赶回酒馆晚了')
})
