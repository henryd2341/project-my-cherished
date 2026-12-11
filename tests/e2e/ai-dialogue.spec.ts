import { visit, continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
import { protocolEvents, queryEvents, sseText, type Protocol } from '../fixtures/ai-streams'
import { initialPersonality } from '../../src/content/rules'

async function settings(page: Page, protocol: Protocol) {
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByText('模型与连接设置', { exact: true }).click()
  await page.getByLabel('启用 AI', { exact: true }).check()
  await page.getByRole('combobox', { name: '协议', exact: true }).selectOption(protocol)
  await page.getByLabel('完整请求地址').fill('https://dialogue-fixture.invalid/generate')
  await page.getByLabel('模型 ID', { exact: true }).fill('fixture-model')
  await page.getByLabel('API 密钥', { exact: true }).fill('fixture-secret')
  await page.getByRole('button', { name: '保存模型设置' }).click()
  await expect(page.getByRole('status')).toContainText('没有发送请求')
  await page.keyboard.press('Escape')
}
async function ready(page: Page, protocol: Protocol, school = false) {
  await openNewGame(page); await page.getByLabel('家长姓名', { exact: true }).fill('林')
  await createAndEnterMonth(page)
  await settings(page, protocol)
  await page.getByRole('button', { name: '本月安排', exact: true }).click()
  await page.getByLabel('教育方针').selectOption('considerate'); await page.getByRole('button', { name: '确认本月方针' }).click()
  await page.getByRole('button', { name: '本月逃课', exact: true }).click()
  await expect(page.getByRole('heading', { name: '本月安排已完成' })).toBeVisible(); await page.keyboard.press('Escape')
  if (school) await visit(page, '皇家学院')
  await page.getByRole('button', { name: school ? '与同学交流' : '与女儿交流', exact: true }).click()
}
async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { captureSave } = await import('/src/persistence/saves.ts' as string)
    const { readLatestRun } = await import('/src/persistence/repository.ts' as string)
    return captureSave((await readLatestRun()).runId)
  })
}

function settlementInput(messageId: number, delta: number, slot = '/includeInKey') {
  return { patches: [
    { op: 'add', path: '/deltas/relationships/parent', value: { delta, sourceMessageIds: [messageId] } },
    { op: 'add', path: '/personalityUpdate', value: { text: initialPersonality + '开始愿意停下来听家长解释。', sourceMessageIds: [messageId] } },
    { op: 'add', path: '/facts/-', value: { text: '家长与女儿认真倾听彼此。', kind: 'relationship', subjectIds: ['parent', 'daughter'], sourceMessageIds: [messageId], knownBy: ['parent', 'daughter'], disclosures: [] } },
    { op: 'add', path: slot, value: true },
    { op: 'replace', path: '/summary', value: '家长与女儿认真倾听彼此。' },
  ] }
}
test('查阅交流指南后保留未发送的文字、选区和焦点', async ({page}) => {
  await ready(page, 'responses')
  await page.getByRole('button', {name:'AI 对话：亲子'}).click()
  const input = page.getByLabel('你的话', {exact:true})
  await input.fill('今天在学院过得如何？')
  await input.evaluate((el:HTMLTextAreaElement) => el.setSelectionRange(2,5))
  for (const how of ['shortcut','click']) {
    if (how === 'shortcut') await page.keyboard.press('Control+Shift+H')
    else await page.getByRole('dialog', {name:'交流'}).getByRole('button',{name:'玩法指南'}).click()
    await expect(page.getByRole('heading',{name:'和女儿相处'})).toBeVisible()
    await page.keyboard.press('Control+Shift+H')
    await page.keyboard.press('Escape')
    await expect(input).toBeFocused()
    await expect(input).toHaveValue('今天在学院过得如何？')
    expect(await input.evaluate((el:HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([2,5])
  }
})

for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) test(`15 ${protocol} 重提候选、实际预览、刷新恢复及玩家确认`, async ({ page }, info) => {
  let requests = 0
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    requests++
    if (requests === 2) {
      const id = (await snapshot(page)).draft.messages[1].modelNo
      const calls = [10, 5].map((delta, i) => ({ id: `proposal-${i}`, name: 'submit_draft', arguments: JSON.stringify(settlementInput(id, delta, protocol === 'responses' ? '/includeInFamilyTalk' : '/includeInKey')) }))
      await route.fulfill({ contentType: 'text/event-stream', body: sseText(queryEvents(protocol, calls)) })
    } else await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents(protocol)).replaceAll('测试', '我会慢慢说，谢谢你愿意听。') })
  })
  await ready(page, protocol); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('今天我愿意认真听你说话。'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  const original = await snapshot(page)
  await page.getByRole('button', { name: '结束对话，生成结算预览', exact: true }).click()
  await expect(page.getByRole('heading', { name: '结算预览 · 尚未生效' })).toBeVisible()
  const opened = await snapshot(page)
  expect(opened.run.daughter).toEqual(original.run.daughter); expect(opened.run.actionPoints).toBe(6)
  expect(opened.draft.proposalVersion).toBe(2); expect(opened.draft.messages).toEqual(original.draft.messages)
  await expect(page.getByText('亲子感情：50 → 56', { exact: false })).toBeVisible()
  await expect(page.getByText('性格更新前：' + initialPersonality, { exact: true })).toBeVisible()
  await expect(page.getByText('性格提议：' + initialPersonality + '开始愿意停下来听家长解释。', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', {name:'结算预览'})).toContainText(protocol === 'responses' ? '总结收录：亲子核心对话。' : '总结收录：女儿的重要经历。')
  await page.getByText('核对变化依据（1 条原文）').click()
  await page.getByRole('region', { name: '结算预览' }).screenshot({ path: info.outputPath(`15-${protocol}-preview.png`) })
  await page.reload(); await page.getByRole('button', { name: '继续未结算交流', exact: true }).click()
  expect(requests).toBe(3)
  await expect(page.getByRole('heading', { name: '结算预览 · 尚未生效' })).toBeVisible()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.getByRole('button', { name: '确认结算 · 消耗 1 行动点' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath(`15-${protocol}-landscape.png`) })
  await page.getByRole('button', { name: '确认结算 · 消耗 1 行动点' }).click()
  await expect(page.getByRole('status')).toContainText('交流已保存')
  const done = await snapshot(page)
  expect(done.run.daughter.parentBond).toBe(56); expect(done.run.actionPoints).toBe(5); expect(done.facts).toHaveLength(1)
  expect(done.run.daughter.personality).toContain('开始愿意停下来听家长解释。'); expect(done.draft).toBeNull()
  expect(done.history.find((r: any) => r.kind === 'interaction').messages).toEqual(original.draft.messages)
})
test('15 停止中间候选后手动重试；返聊撤销预览而不发奖励', async ({ page }, info) => {
  let requests = 0, release: (() => void) | undefined, stopped = false
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    requests++
    if (requests === 2 || requests === 4) {
      const id = (await snapshot(page)).draft.messages[1].modelNo
      await route.fulfill({ contentType: 'text/event-stream', body: sseText(queryEvents('responses', [{ id: 'proposal', name: 'submit_draft', arguments: JSON.stringify(settlementInput(id, 5)) }])) })
    } else {
      if (requests === 3) await new Promise<void>(resolve => { release = resolve })
      await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses')) }).catch(() => {})
    }
  })
  await ready(page, 'responses'); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('认真听你解释。'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  await page.getByRole('button', { name: '结束对话，生成结算预览' }).click(); await expect.poll(() => requests).toBe(3)
  const interim = await snapshot(page); expect(interim.draft.preview).not.toBeNull(); expect(interim.draft.stage).toBe('dialogue')
  await expect(page.getByRole('button', { name: '确认结算 · 消耗 1 行动点' })).toHaveCount(0)
  await page.getByRole('button', { name: '停止生成', exact: true }).click(); stopped = true; release?.()
  await expect(page.getByRole('button', { name: '结束对话，生成结算预览' })).toBeEnabled()
  expect((await snapshot(page)).draft.preview).toBeNull(); expect(stopped).toBe(true)
  await page.reload(); await page.getByRole('button', { name: '继续未结算交流', exact: true }).click(); expect(requests).toBe(3)
  await page.getByRole('button', { name: '结束对话，生成结算预览' }).click()
  await expect(page.getByRole('heading', { name: '结算预览 · 尚未生效' })).toBeVisible()
  await page.getByRole('button', { name: '返回对话澄清 · 丢弃本次候选' }).click()
  await expect(page.getByLabel('你的话', { exact: true })).toBeEnabled()
  const returned = await snapshot(page)
  expect(returned.draft.preview).toBeNull(); expect(returned.draft.proposal).toBeNull(); expect(returned.draft.proposalVersion).toBe(2)
  expect(returned.run.actionPoints).toBe(6); expect(returned.run.daughter.parentBond).toBe(50)
  await page.screenshot({ path: info.outputPath('15-return-to-dialogue.png') })
})
for (const action of ['read', 'refresh'] as const) test(`15 ${action} 区分跨页只读与请求所有者中断`, async ({ page, context }) => {
  let requests = 0, release: (() => void) | undefined
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    requests++
    if (requests === 2) {
      const id = (await snapshot(page)).draft.messages[1].modelNo
      await route.fulfill({ contentType: 'text/event-stream', body: sseText(queryEvents('responses', [{ id: 'candidate', name: 'submit_draft', arguments: JSON.stringify(settlementInput(id, 5)) }])) })
    } else {
      if (requests === 3) await new Promise<void>(resolve => { release = resolve })
      await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses')) }).catch(() => {})
    }
  })
  await ready(page, 'responses'); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('请听听我的想法。'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  await page.getByRole('button', { name: '结束对话，生成结算预览' }).click(); await expect.poll(() => !!release).toBe(true)
  const interim = await snapshot(page)
  expect(interim.draft.preview).not.toBeNull()
  const other = await context.newPage(); await continueGame(other)
  await other.getByRole('button', { name: '存档与备份', exact: true }).click()
  await other.getByLabel('检查点名称').fill('活跃候选'); await other.getByRole('button', { name: '保存当前检查点' }).click()
  await expect(other.getByRole('status')).toContainText('检查点已保存')
  expect((await snapshot(other)).run.revision).toBe(interim.run.revision)
  expect((await snapshot(other)).draft.preview).toEqual(interim.draft.preview)
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()
  if (action === 'refresh') {
    await page.reload(); await page.getByRole('button', { name: '继续未结算交流', exact: true }).click()
    const recovered = await snapshot(page)
    expect(recovered.draft.preview).toBeNull(); expect(recovered.draft.proposal).toBeNull()
    expect(recovered.draft.messages).toEqual(interim.draft.messages)
    expect(recovered.commandReceipts.some((r: any) => r.result?.kind === 'preview')).toBe(false)
    await expect(page.getByRole('button', { name: '确认结算 · 消耗 1 行动点' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '结束对话，生成结算预览' })).toBeEnabled()
  }
  release!()
  if (action === 'read') {
    await expect(page.getByRole('heading', { name: '结算预览 · 尚未生效' })).toBeVisible()
    await page.getByRole('button', { name: '确认结算 · 消耗 1 行动点' }).click()
    await expect(page.getByRole('status')).toContainText('交流已保存')
    expect((await snapshot(page)).run.daughter.parentBond).toBe(56)
  }
  expect(requests).toBe(3)
  await other.close()
})
for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) test(`${protocol} 多轮、附加指示、重生成及固定回退不叠加结算`, async ({ page }, info) => {
  let calls = 0
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    calls++
    const body = JSON.stringify(route.request().postDataJSON())
    expect(body).toContain('assistant_role'); expect(body).toContain('今天想聊什么')
    expect(body).not.toContain('fixture-secret')
    if (calls > 1) expect(body).toContain('请简短回应')
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents(protocol)).replaceAll('测试', `回复${calls}`) })
  })
  await ready(page, protocol)
  await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  expect(calls).toBe(0)
  await expect(page.getByText('家 · 扮演家长', { exact: false }).first()).toBeVisible()
  await page.getByLabel('你的话', { exact: true }).fill('今天想聊什么？')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  await page.getByText('更多对话选项', { exact: true }).click()
  await page.getByRole('button', { name: '修改附加指示（先停止生成）' }).click()
  await page.getByLabel('用户附加指示').fill('请简短回应')
  await page.getByRole('button', { name: '保存附加指示' }).click()
  await expect(page.getByRole('status')).toContainText('附加指示已保存')
  await page.getByLabel('你的话', { exact: true }).fill('再说一点吧。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')

  await page.getByRole('button', { name: '重生成最新回复' }).click()
  await expect(page.getByRole('status')).toContainText('新回复已保存')
  expect(calls).toBe(3)
  const data = await snapshot(page)
  expect(data.draft.messages).toHaveLength(5); expect(data.run.contextActivation.narrative.ordinal).toBe(2)
  await page.screenshot({ path: info.outputPath(`13-${protocol}.png`) })
  await page.getByRole('button', { name: '转固定经过' }).click()
  expect((await snapshot(page)).draft.mode).toBe('ai')
  await page.getByRole('button', { name: '确认替换为固定经过' }).click()
  await expect(page.getByRole('button', { name: '结束交流，查看结算预览' })).toBeVisible()
  await page.getByRole('button', { name: '结束交流，查看结算预览' }).click()
  await page.getByRole('button', { name: '确认结算 · 消耗 1 行动点' }).click()
  await expect(page.getByRole('status')).toContainText('交流已保存')
  const result = await snapshot(page)
  expect(result.run.actionPoints).toBe(5); expect(result.run.daughter.parentBond).toBe(51)
  expect(result.run.contextActivation.narrative.ordinal).toBe(0)
  expect(JSON.stringify(result.history)).not.toContain('今天想聊什么')
})
test('NPC 生成停止、刷新手动恢复、跨页换配置与横屏输入', async ({ page, context }, info) => {
  let calls = 0, release: (() => void) | undefined, delay = true
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    calls++
    if (delay) await new Promise<void>(resolve => { release = resolve })
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('chat-completions')) }).catch(() => {})
  })
  await ready(page, 'chat-completions', true)
  await page.getByRole('button', { name: 'AI 对话：乔斯琳', exact: false }).click()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.getByLabel('你的话', { exact: true }).fill('我想看看你的小风车。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect.poll(() => calls).toBe(1)
  await page.getByRole('button', { name: '停止生成', exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('13-landscape-generating.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '停止生成', exact: true }).click(); release?.()
  await expect(page.getByRole('button', { name: '重试上一条输入' })).toBeDisabled()
  await page.reload(); expect(calls).toBe(1)
  await page.getByRole('button', { name: '继续未结算交流', exact: true }).click()
  await expect(page.getByText('我想看看你的小风车。', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.getByRole('button', { name: '重试上一条输入' }).click()
  await expect.poll(() => calls).toBe(2)
  const other = await context.newPage(); await continueGame(other)
  await settings(other, 'chat-completions')
  release?.(); await expect(page.getByRole('button', { name: '重试上一条输入' })).toBeVisible()
  expect((await snapshot(page)).draft.messages).toHaveLength(2)
  await other.close(); delay = false
  await page.getByRole('button', { name: '重试上一条输入' }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  expect(calls).toBe(3); expect((await snapshot(page)).run.contextActivation.narrative.ordinal).toBe(1)
  await page.setViewportSize({ width: 844, height: 240 })
  await page.getByLabel('你的话', { exact: true }).fill('谢谢你')
  await page.getByRole('button', { name: '发送', exact: true }).scrollIntoViewIfNeeded()
  const input = await page.getByLabel('你的话', { exact: true }).boundingBox(), send = await page.getByRole('button', { name: '发送', exact: true }).boundingBox()
  expect(input!.y).toBeGreaterThanOrEqual(0); expect(send!.y + send!.height).toBeLessThanOrEqual(240)
  await page.screenshot({ path: info.outputPath('13-keyboard-sized-viewport.png') })
})
test('重生成撤销事务等待时关闭，不会在解锁后发送新请求', async ({ page }) => {
  let calls = 0
  await page.route('https://dialogue-fixture.invalid/**', async route => { calls++; await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses')) }) })
  await ready(page, 'responses'); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('你好'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('cherished-game'); request.onsuccess = () => resolve(request.result) })
    const tx = db.transaction('drafts', 'readwrite'); let hold = true
    ;(window as unknown as { releaseDraft: () => void }).releaseDraft = () => { hold = false }
    const keep = () => { const request = tx.objectStore('drafts').getAll(); request.onsuccess = () => { if (hold) keep() } }; keep(); tx.oncomplete = () => db.close()
  })
  await page.getByText('更多对话选项', { exact: true }).click()
  await page.getByRole('button', { name: '重生成最新回复' }).click()
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.evaluate(() => (window as unknown as { releaseDraft: () => void }).releaseDraft())
  await page.getByRole('button', { name: '继续未结算交流', exact: true }).click()
  await page.getByText('更多对话选项', { exact: true }).click()
  await expect(page.getByRole('button', { name: '重生成最新回复' })).toBeEnabled()
  expect(calls).toBe(1); expect((await snapshot(page)).draft.messages).toHaveLength(3)
})
for (const action of ['load', 'import', 'preset'] as const) test(`跨页 ${action} 实际入口停止旧请求，只读快照与预览不停止`, async ({ page, context }) => {
  let release!: () => void, calls = 0
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    calls++; await new Promise<void>(resolve => { release = resolve })
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses')) }).catch(() => {})
  })
  await ready(page, 'responses'); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('保留输入，不接收迟到回复'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect.poll(() => calls).toBe(1)
  const original = (await snapshot(page)).run.runId
  const other = await context.newPage(); await continueGame(other)
  if (action === 'preset') {
    await other.getByRole('button', { name: '设置', exact: true }).click(); await other.getByText('模型与连接设置', { exact: true }).click()
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()
    await other.getByText('预设地址与密钥管理', { exact: true }).click()
    await other.getByRole('button', { name: 'DeepSeek', exact: true }).click()
  } else {
    await other.getByRole('button', { name: '存档与备份', exact: true }).click()
    await other.getByLabel('检查点名称').fill('生成进行中'); await other.getByRole('button', { name: '保存当前检查点' }).click()
    await expect(other.getByRole('status')).toContainText('检查点已保存')
    if (action === 'import') {
      const text = await other.evaluate(async id => { const { exportSave } = await import('/src/application/saves.ts' as string); return exportSave(id) }, original)
      await other.getByLabel('选择存档 JSON').setInputFiles({ name: 'pending.json', mimeType: 'application/json', buffer: Buffer.from(text) })
      await expect(other.getByRole('region', { name: '导入预览' })).toBeVisible()
    }
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()
    await other.getByRole('button', { name: action === 'load' ? '读档为新进度 · 生成进行中' : '确认导入为新进度', exact: true }).click()
  }
  await expect(page.getByRole('button', { name: '重试上一条输入' })).toBeVisible({ timeout: 1500 })
  release()
  const stored = await page.evaluate(async id => { const { captureSave } = await import('/src/persistence/saves.ts' as string); return captureSave(id) }, original)
  expect(stored.draft.messages).toHaveLength(2); expect(calls).toBe(1)
  await other.close()
})

for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) test(`14 ${protocol} 自动查询、纠错、原文回传及可恢复轨迹`, async ({ page }, info) => {
  let requests = 0; const originId = 1
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    requests++
    const body = JSON.stringify(route.request().postDataJSON())
    if (requests === 2) { expect(body).toContain('PERMISSION_DENIED'); expect(body).toContain('retryableByModel'); if (protocol !== 'chat-completions') expect(body).toContain('opaque-fixture') }
    if (requests === 3) { expect(body).toContain(String(originId)); expect(body).toContain('source-text'); expect(body).toContain('grantsKnowledge') }
    const events: Record<string, unknown>[] = requests === 1 ? queryEvents(protocol, [{ id: 'restricted', name: 'query_data', arguments: '{"path":"/settings"}' }])
      : requests === 2 ? queryEvents(protocol, [{ id: 'origin', name: 'read_history', arguments: JSON.stringify({ recordId: originId }) }]) : protocolEvents(protocol)
    if (protocol === 'chat-completions' && requests === 3) {
      events.splice(1, 2, { id: 'chat-test', object: 'chat.completion.chunk', created: 1, model: 'fixture-model', choices: [{ index: 0, delta: { content: '她把书轻轻合上。\n梅芙：我还记得入学那天。' }, finish_reason: null }] })
    }
    if (protocol === 'chat-completions' && requests === 2) events.unshift({ id: 'chat-query', object: 'chat.completion.chunk', created: 1, model: 'fixture-model', choices: [{ index: 0, delta: { content: '我先查一下原文。' }, finish_reason: null }] })
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(events) })
  })
  await ready(page, protocol)
  await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('请查阅初识记录，再回答。'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  const trace = page.getByText('查询记录 · 工具调用 2/16 · 实际模型请求 3 次', { exact: true })
  await trace.click(); await page.getByText('参数与只读结果', { exact: true }).last().click()
  await expect(page.locator('pre').last()).toContainText(String(originId))
  await expect(page.locator('pre').last()).toContainText('source-text')
  expect(requests).toBe(3)
  const data = await snapshot(page)
  expect(data.run.contextActivation.narrative.ordinal).toBe(1); expect(data.run.actionPoints).toBe(6)
  expect(data.draft.messages.at(-1)!.toolTrace.calls).toHaveLength(2)
  if (protocol === 'chat-completions') {
    await expect(page.getByText('过程说明：我先查一下原文。')).toBeVisible()
    expect(data.draft.messages.at(-1)!.text).toBe('她把书轻轻合上。\n梅芙：我还记得入学那天。')
    await expect(page.getByRole('region', {name: '对话流'}).locator('.utterance:not(.player) .plaque')).toHaveText('梅芙')
  }
  await page.screenshot({ path: info.outputPath(`14-${protocol}-trace.png`) })
  await page.reload(); await page.getByRole('button', { name: '继续未结算交流', exact: true }).click()
  await expect(trace).toBeVisible(); expect(requests).toBe(3)
  if (protocol === 'responses') {
    await page.setViewportSize({ width: 844, height: 390 }); await trace.click()
    await page.getByText('参数与只读结果', { exact: true }).last().click()
    await page.getByLabel('你的话', { exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('14-landscape-trace.png') })
  }
  await page.getByText('更多对话选项', { exact: true }).click()
  await page.getByRole('button', { name: '重生成最新回复' }).click(); await expect(page.getByRole('status')).toContainText('新回复已保存')
  await expect(page.getByText('查询记录 · 工具调用 2/16 · 实际模型请求 3 次', { exact: true })).toHaveCount(0)
})
test('工具用满后仍能回答，刷新保留分开的工具次数和实际请求数', async ({ page }, info) => {
  let requests = 0
  await page.route('https://dialogue-fixture.invalid/**', route => {
    requests++
    const events = requests <= 16 ? queryEvents('responses', [{ id: `query-${requests}`, name: 'query_data', arguments: '{"path":"/state/money"}' }]) : protocolEvents('responses')
    return route.fulfill({ contentType: 'text/event-stream', body: sseText(events) })
  })
  await ready(page, 'responses')
  await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('查完后和我说一声。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  const counts = page.getByText('查询记录 · 工具调用 16/16 · 实际模型请求 17 次', { exact: true })
  await expect(counts).toBeVisible()
  await page.screenshot({ path: info.outputPath('tool-budget.png') })
  await page.reload()
  await page.getByRole('button', { name: '继续未结算交流', exact: true }).click()
  await expect(counts).toBeVisible()
  expect(requests).toBe(17)
})
test('14 自动续接中的停止与竖屏，不接受迟到工具或新增请求', async ({ page }, info) => {
  let requests = 0, release!: () => void
  await page.route('https://dialogue-fixture.invalid/**', async route => {
    requests++
    if (requests === 2) await new Promise<void>(resolve => { release = resolve })
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(queryEvents('chat-completions', [{ id: `call-${requests}`, name: 'query_data', arguments: '{"path":"/state/money"}' }])) }).catch(() => {})
  })
  await ready(page, 'chat-completions'); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('查询零钱'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect.poll(() => requests).toBe(2)
  await expect(page.getByRole('status')).toContainText('正在发送第 2 次模型请求')
  await page.getByText('查询记录 · 工具调用 1/16 · 实际模型请求 2 次', { exact: true }).click()
  await page.screenshot({ path: info.outputPath('14-continuation.png') })
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole('button', { name: '停止生成', exact: true }).click(); release()
  await expect(page.getByRole('button', { name: '重试上一条输入' })).toBeDisabled()
  expect(requests).toBe(2); expect((await snapshot(page)).draft.messages).toHaveLength(2)
  await expect(page.getByText('查询记录 · 工具调用 1/16 · 实际模型请求 2 次', { exact: true })).toHaveCount(0)
})
test('14 合法导入的极深 JSON 轨迹直接显示，不递归格式化', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
  await page.route('https://dialogue-fixture.invalid/**', route => route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses')) }))
  await ready(page, 'responses'); await page.getByRole('button', { name: 'AI 对话：亲子', exact: true }).click()
  await page.getByLabel('你的话', { exact: true }).fill('你好'); await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  const text = await page.evaluate(async () => {
    const { exportSave } = await import('/src/application/saves.ts' as string)
    const { readLatestRun } = await import('/src/persistence/repository.ts' as string)
    const save = JSON.parse(await exportSave((await readLatestRun()).runId))
    save.draft.messages.at(-1)!.toolTrace = { requests: 2, calls: [{ request: 1, requestId: crypto.randomUUID(), toolCallId: 'deep', toolName: 'unknown_tool', input: '['.repeat(7000) + '0' + ']'.repeat(7000), result: '{"ok":false}' }] }
    return JSON.stringify(save)
  })
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: '存档与备份', exact: true }).click()
  await page.getByLabel('选择存档 JSON').setInputFiles({ name: 'deep-trace.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  await page.getByRole('button', { name: '确认导入为新进度', exact: true }).click()
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: '继续未结算交流', exact: true }).click()
  await page.getByText('查询记录 · 工具调用 1/16 · 实际模型请求 2 次', { exact: true }).click()
  await page.getByText('参数与只读结果', { exact: true }).click()
  await expect(page.locator('pre').first()).toHaveText('['.repeat(7000) + '0' + ']'.repeat(7000))
  expect(errors).toEqual([])
})

for (const family of [true,false]) test(`交流模态框：${family?'家庭':'学院'}发言、合并旁白、核对原文与续读`,async({page},info)=>{
  const who=family?'梅芙':'乔斯琳'
  const prose=family?'她把椅子挪近一点。\n窗外的小鸟还停在枝头。':'一枚垫圈滚到了桌角。\n乔斯琳赶紧按住了它。'
  const speech=family?'你能陪我再看一会儿吗？':'还好没掉下去。'
  const reply=prose+'\n'+who+'：'+speech
  let calls=0
  await page.route('https://dialogue-fixture.invalid/**',async route=>{
    calls++;await route.fulfill({contentType:'text/event-stream',body:sseText(protocolEvents('anthropic-messages')).replaceAll('测试',JSON.stringify(reply).slice(1,-1))})
  })
  await ready(page,'anthropic-messages',!family)
  await page.getByRole('button',{name:family?'AI 对话：亲子':'AI 对话：乔斯琳·卡特',exact:true}).click()
  await page.getByLabel('你的话',{exact:true}).fill(family?'今天还有什么新发现？':'诶，怎么啦？')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('完整回复已保存')
  const stream=page.getByRole('region',{name:'对话流'})
  await expect(stream.locator('.narration')).toHaveCount(2)
  await expect(stream.locator('.narration').last()).toContainText(prose.split('\n')[1]!)
  await expect(stream.locator('.player .plaque')).toHaveText(family?'林':'梅芙')
  await expect(stream.locator('.utterance:not(.player) .plaque')).toHaveText(who)
  await expect(stream.getByText(speech,{exact:true})).toBeVisible()
  for (const img of await stream.locator('.bust img').all()) await img.evaluate((n:HTMLImageElement)=>n.decode())
  if(family)expect(await stream.locator('.parent img').getAttribute('src')).toBe(await page.locator('footer .avatar').getAttribute('src'))
  await page.screenshot({path:info.outputPath(family?'family-talk.png':'school-talk.png')})
  if(!family){
    await page.setViewportSize({width:844,height:390})
    await expect(stream.getByText(speech,{exact:true})).toBeInViewport()
    await expect(page.getByRole('button',{name:'发送',exact:true})).toBeInViewport()
    await page.screenshot({path:info.outputPath('school-landscape.png')})
  }
  await page.getByRole('button',{name:'查看原文'}).click()
  await expect(page.getByRole('region',{name:'对话原文'}).locator('p').last()).toHaveText(reply)
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'继续未结算交流'}).click()
  await expect(stream.getByText(speech,{exact:true})).toBeVisible()
  expect(calls).toBe(1);expect((await snapshot(page)).draft.messages.at(-1)!.text).toBe(reply)
})
