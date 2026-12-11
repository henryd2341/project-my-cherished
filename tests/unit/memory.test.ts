import { modelRefs } from '../../src/domain/modelRefs'
import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { closeGameDB } from '../../src/persistence/repository'
import { captureSave } from '../../src/persistence/saves'
import * as saves from '../../src/persistence/saves'
import { memoryProjection, validateMemory, validateCompression } from '../../src/domain/memory'
import { contextInput, fitContext } from '../../src/application/context'
import { buildContext } from '../../src/ai/contextPlan'
import { executeQuery } from '../../src/application/queries'
import type { RunState } from '../../src/domain/state'
import type { CompleteMessage } from '../../src/domain/interaction'
import { organizeMemory, applyMemory } from '../../src/application/memory'
import { sendDialogue, regenerateReply, fixedFallback } from '../../src/application/dialogue'
import { closeSettingsDB, saveAiSettings, clearApiKeys } from '../../src/persistence/ai-settings'
import { exportSave, inspectSave, importSave, loadCheckpoint } from '../../src/application/saves'
import { createCheckpoint } from '../../src/persistence/saves'
import { stopRequests } from '../../src/ai/requestLifetime'
import { protocolEvents, queryEvents, streamResponse, type Protocol } from '../fixtures/ai-streams'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
beforeEach(async () => { vi.restoreAllMocks(); stopRequests(); await closeGameDB(); await closeSettingsDB(); await deleteDB('cherished-game'); await deleteDB('cherished-settings') })
async function sample() {
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', appearance: '', familyLife: '' }, () => true)
  run = await choosePolicy(command(run), 'independent', () => true); run = await skipSchool(command(run), () => true)
  run = (await beginInteraction(command(run), 'talk_parent', () => true)).run
  run = (await previewInteraction(command(run), run.pendingInteractionId!, () => true)).run
  const draft = (await captureSave(run.runId)).draft!
  run = (await confirmInteraction(command(run), draft.id, draft.preview!.id, () => true)).run
  return captureSave(run.runId)
}
it('按事实而非整段闲聊保留旧约定、信息差与新关系依据；普通细节退出核心仍可查询原文', async () => {
  const data = await sample(), original = data.facts[0]!, record = data.history.find(row => row.recordId === original.sourceRecordId)!
  const promise = { ...original, id: crypto.randomUUID(), kind: 'promise' as const, text: '下月一起去河岸，尚未兑现。' }
  const secret = { ...original, id: crypto.randomUUID(), text: '女儿隐瞒打翻墨水，家长尚不知情。', knownBy: ['daughter' as const] }
  data.facts.push(promise, secret)
  const cloud = { ...original, id: crypto.randomUUID(), text: '这天看到一朵像茶壶的云。' }
  data.facts.push(cloud)
  data.run.memory = { ordinaryFactIds: [cloud.id] }
  const projected = memoryProjection(data.run, data.history, data.facts)
  expect(projected.eventSummary.familyTalk).toEqual([])
  expect(projected.coreFacts.join('\n')).toContain(promise.text); expect(projected.coreFacts.join('\n')).toContain(secret.text)
  expect(projected.core.get(record.recordId)).toContain(promise.text)
  expect(projected.core.get(record.recordId)).toContain(secret.text)
  expect(projected.core.get(record.recordId)).not.toContain(cloud.text)
  expect(() => validateMemory(data.run, data.facts, { ordinaryFactIds: [secret.id] })).toThrow('不能移出')
  expect(projected.marginal.join('')).not.toContain(record.recordId)
  expect(executeQuery(data, 'read_history', { recordId: record.recordId })).toMatchObject({ ok: true })
  expect(data.history.find(row => row.recordId === record.recordId)).toEqual(record)
  expect(() => validateMemory(data.run, data.facts, { ordinaryFactIds: [promise.id] })).toThrow('不能移出')
  const disclosure = { ...secret, id: crypto.randomUUID(), text: '女儿主动坦白打翻墨水。', knownBy: ['parent' as const, 'daughter' as const], supersedesFactId: secret.id }
  data.facts.push(disclosure)
  const updated = memoryProjection(data.run, data.history, data.facts).core.get(record.recordId)!
  expect(updated).toContain(disclosure.text); expect(updated).not.toContain(secret.text)
})
it('压缩只替代覆盖原文，不参与 WORLD 关键词，结算仍能读取完整带ID原文', async () => {
  const data = await sample()
  data.run = (await beginInteraction(command(data.run), 'talk_parent', () => true, 'ai')).run
  data.draft = (await captureSave(data.run.runId)).draft!
  const messages: CompleteMessage[] = ['旧输入', '旧回答', '最近输入', '最近回答'].map((text, i) => ({ id: crypto.randomUUID(), role: i % 2 ? 'assistant' : 'user', speakerId: i % 2 ? 'narrator' : 'parent', speakerName: '测试', text, createdAt: i }))
  data.draft.messages = messages; data.draft.contentRevision = 5
  data.draft.compression = { contentRevision: 5, messageIds: messages.slice(0, 2).map(m => m.id), text: '乔斯琳与贝雷妮丝：只是压缩文本里的名字。' }
  const input = contextInput({ ...data, draft: null }, 'dialogue', crypto.randomUUID())
  input.messageNo = id => modelRefs(data.history, data.draft).number('message', id)
  input.messages = messages; input.compression = data.draft.compression
  const built = await buildContext(input)
  expect(built.plan.chatHistory).toHaveLength(2)
  expect(built.plan.userTail).toContain('只是压缩文本')
  expect(built.plan.chatHistory.map(m => m.content).join('')).not.toContain('旧回答')
  expect(built.snapshot.selectedBlockIds).not.toContain('character_jocelyn_carter')
  expect((await buildContext({ ...input, group: 'settlement' })).plan.chatHistory).toHaveLength(4)
  expect(() => validateCompression(data.draft!)).not.toThrow()
  data.draft.messages[0] = { ...messages[0]!, id: crypto.randomUUID() }
  expect(() => validateCompression(data.draft!)).toThrow('已失效')
})
it('预算先丢边缘记忆，核心/WORLD和有效聊天仍超限则明确停止', async () => {
  const data = await sample(), input = contextInput(data, 'dialogue', crypto.randomUUID())
  input.marginalMemories = ['可裁减普通经历'.repeat(1000)]
  const untrimmed = await fitContext(input, { maxInputBytes: 200000, maxOutputTokens: 64 })
  const trimmed = await fitContext(input, { maxInputBytes: untrimmed.bytes - 10000, maxOutputTokens: 64 })
  expect(trimmed.plan.userTail).not.toContain('可裁减普通经历')
  expect(trimmed.plan.userPrelude).toEqual(untrimmed.plan.userPrelude)
  expect(trimmed.snapshot).toEqual(untrimmed.snapshot)
  await expect(fitContext(input, { maxInputBytes: 10, maxOutputTokens: 64 })).rejects.toThrow('核心')
})
const response = (protocol: Protocol, text: string) => streamResponse(protocolEvents(protocol).map((event: any) => {
  if (event.type === 'response.output_text.delta') return { ...event, delta: text }
  if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') return { ...event, delta: { ...event.delta, text } }
  if (event.choices?.[0]?.delta?.content) return { ...event, choices: [{ ...event.choices[0], delta: { content: event.choices[0].delta.content === '测' ? text : '' } }] }
  return event
}))
async function aiSample(protocol: Protocol = 'responses') {
  await saveAiSettings({ enabled: true, dialogue: { protocol, endpointUrl: 'https://example.com/model', apiKey: 'fixture-secret', model: 'fixture-model' }, settlement: { mode: 'inherit' }, clothing: { mode: 'inherit' } }, 0)
  let data = await sample()
  data.run = (await beginInteraction(command(data.run), 'talk_parent', () => true, 'ai')).run
  for (const input of ['我答应下月还书。', '今天聊聊云朵。']) {
    await sendDialogue(command(data.run), data.run.pendingInteractionId!, input, () => true, () => {}, async () => response(protocol, '我们记着约定，也继续聊着。'))
    data = await captureSave(data.run.runId)
  }
  return data
}
it.each<Protocol>(['responses', 'chat-completions', 'anthropic-messages'])('%s 整理只调用一次；人工应用、刷新与导入保留来源，重生成撤销摘要及检查点', async protocol => {
  const data = await aiSample(protocol), body = { ordinaryFacts: [], chatSummary: '尚未结算：家长答应下月还书，女儿听到了。' }
  const transport = vi.fn<typeof fetch>(async () => response(protocol, JSON.stringify(body)))
  const candidate = await organizeMemory(command(data.run), () => true, transport)
  expect(transport).toHaveBeenCalledTimes(1)
  expect((await captureSave(data.run.runId)).draft?.compression).toBeUndefined()
  let run = (await applyMemory(command(data.run), candidate, () => true)).run
  const applied = await captureSave(run.runId), original = data.draft!.messages
  expect(applied.draft?.compression?.messageIds).toEqual(original.slice(0, 3).map(m => m.id))
  expect(applied.history).toEqual(data.history); expect(applied.facts).toEqual(data.facts)
  expect(applied.run.daughter).toEqual(data.run.daughter)
  const built = await buildContext(contextInput(applied, 'dialogue', crypto.randomUUID()))
  expect(built.plan.chatHistory).toHaveLength(2); expect(built.plan.userTail).toContain(body.chatSummary)
  const checked = await inspectSave(await exportSave(run.runId))
  const imported = await importSave(checked)
  expect((await captureSave(imported.runId)).draft?.compression).toEqual(applied.draft?.compression)
  expect(transport).toHaveBeenCalledTimes(1)
  const checkpoint = await createCheckpoint(command(run), '压缩后的旧聊天')
  run = (await regenerateReply(command(run), data.draft!.id, () => true)).run
  expect((await captureSave(run.runId)).draft?.compression).toBeUndefined()
  const restored = await loadCheckpoint(checkpoint.id)
  expect((await captureSave(restored.runId)).draft?.compression).toBeUndefined()
})
it('失败、超权、陈旧预览及固定回退不覆盖旧正式记忆', async () => {
  const data = await aiSample(), draft = data.draft!, old = await captureSave(data.run.runId)
  await expect(organizeMemory(command(data.run), () => true, async () => response('responses', '不是JSON'))).rejects.toThrow('JSON')
  await expect(organizeMemory(command(data.run), () => true, async () => response('responses', JSON.stringify({ ordinaryFacts: [{ factId: 100000, reason: '错误引用不存在的事实' }], chatSummary: null })))).rejects.toThrow('短号')
  expect(await captureSave(data.run.runId)).toEqual(old)
  const candidate = await organizeMemory(command(data.run), () => true, async () => response('responses', JSON.stringify({ ordinaryFacts: [], chatSummary: '旧聊天摘要' })))
  const applied = (await applyMemory(command(data.run), candidate, () => true)).run
  await expect(applyMemory(command(applied), candidate, () => true)).rejects.toThrow('过期')
  const fallback = (await fixedFallback(command(applied), draft.id, () => true)).run
  expect((await captureSave(fallback.runId)).draft?.compression).toBeUndefined()
  expect((await captureSave(fallback.runId)).facts).toEqual(old.facts)
})
it('确认的关系修复说明不会被下一次数值变化挤出核心；整理后仍能读回性格、约定和被移出的原文', async () => {
  let data = await aiSample()
  const plan = async () => {
    const input = contextInput(data, 'dialogue', crypto.randomUUID())
    expect(input.view.eventSummary.familyTalk).toEqual([])
    const { plan } = await buildContext({ ...input, marginalMemories: [] })
    return plan.userPrelude + '\n' + plan.userTail
  }
  async function settle(patches: unknown[], summary: string) {
    let calls = 0
    await sendDialogue(command(data.run), data.draft!.id, null, () => true, () => {}, async () => ++calls === 1
      ? streamResponse(queryEvents('responses', [{ id: 'memory-submit', name: 'submit_draft', arguments: JSON.stringify({ patches: [...modelRefs(data.history, data.draft).convert(patches) as unknown[], { op: 'replace', path: '/summary', value: summary }] }) }]))
      : response('responses', '等待确认。'), undefined, 'settle')
    data = await captureSave(data.run.runId)
    return data.draft!.preview!
  }
  async function confirm() {
    await confirmInteraction(command(data.run), data.draft!.id, data.draft!.preview!.id, () => true)
    data = await captureSave(data.run.runId)
  }
  async function talk(input: string, reply: string) {
    data.run = (await beginInteraction(command(data.run), 'talk_parent', () => true, 'ai')).run
    await sendDialogue(command(data.run), data.run.pendingInteractionId!, input, () => true, () => {}, async () => response('responses', reply))
    data = await captureSave(data.run.runId)
  }
  const ids = data.draft!.messages.slice(1).map(m => m.id)
  const fact = (text: string, kind: string, id: string) => ({ op: 'add', path: '/facts/-', value: { text, kind, subjectIds: ['parent','daughter'], knownBy: ['parent','daughter'], disclosures: [], sourceMessageIds: [id] } })
  const first = await settle([fact('下月一起还书。', 'promise', ids[0]!), fact('今天看云。', 'experience', ids[2]!)], '约好还书，也聊了云。')
  await confirm()
  await talk('上次没等你说完，这次我想听你的想法。', '我还是会先想到自己，不过愿意停一下听你说。')
  const note = '上次没被听完的不快缓和了，愿意继续说。'
  const personality = data.run.daughter.personality + '开始愿意停下来听人解释。'
  const basis = data.draft!.messages.map(m => m.id)
  const repaired = await settle([{ op: 'add', path: '/relationshipNotes/-', value: { target: 'parent', text: note, sourceMessageIds: basis } },
    { op: 'add', path: '/personalityUpdate', value: { text: personality, sourceMessageIds: basis } }], '一起听完了彼此的话。')
  expect((await plan())).not.toContain(personality)
  await confirm()
  await talk('今天也一起读书吧。','好，我愿意，也开始留意别人是否说完了。')
  const nextIds = data.draft!.messages.map(m => m.id)
  await settle([{ op: 'add', path: '/deltas/relationships/parent', value: { delta: 1, sourceMessageIds: nextIds } },
    { op: 'add', path: '/personalityUpdate', value: { text: personality + '会看一眼对方的反应。', sourceMessageIds: nextIds } }], '一起读书。')
  await confirm()
  const before = await plan()
  expect(before).toContain('今天看云。')
  const candidate = await organizeMemory(command(data.run), () => true, async () => response('responses', JSON.stringify({ ordinaryFacts: [{ factId: modelRefs(data.history).number('fact', first.facts[1]!.id), reason: '当天的闲聊已结束' }], chatSummary: null })))
  await applyMemory(command(data.run), candidate, () => true)
  data = await captureSave(data.run.runId)
  const after = await plan()
  expect(after).not.toContain('今天看云。'); expect(after).toContain('下月一起还书。')
  expect(after).toContain(note); expect(after).toContain('recordId=' + modelRefs(data.history).number('record', repaired.recordId)); expect(after).toContain(JSON.stringify(basis.map(id => modelRefs(data.history).number('message', id))))
  expect(after).toContain(data.run.daughter.personality)
  const excerpt = (world: string) => world.split(/\r?\n/).filter(line => line.includes('下月一起还书。') || line.includes('今天看云。') || line.includes('性格基底:')).map(line => line.slice(line.includes('{"factId') ? line.indexOf('{"factId') : 0).replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, '[ID]')).sort().join('\n')
  expect({ before: excerpt(before), after: excerpt(after) }).toMatchSnapshot()
  expect(JSON.stringify(executeQuery(data, 'read_history', { recordId: first.recordId }))).toContain('今天聊聊云朵。')
  const imported = await importSave(await inspectSave(await exportSave(data.run.runId)))
  data = await captureSave(imported.runId); expect(await plan()).toEqual(after)
  // A new relationship note removes the first update's independent note protection.
  await talk('我们今天试试轮流说话。', '轮到你了，我先听。')
  await settle([{ op: 'add', path: '/relationshipNotes/-', value: { target: 'parent', text: '开始轮流说话。', sourceMessageIds: data.draft!.messages.map(m => m.id) } }], '互相倾听。')
  await confirm()
  const coreOnly = await buildContext({ ...contextInput(data, 'dialogue', crypto.randomUUID()), marginalMemories: [] })
  expect(coreOnly.plan.userTail).toContain('recordId=' + modelRefs(data.history).number('record', repaired.recordId))
  expect(coreOnly.plan.userTail).toContain(JSON.stringify(basis.map(id => modelRefs(data.history).number('message', id))))
})
it('设置改变或用户停止时丢弃迟到结果，未生成缓存的存档按原文恢复', async () => {
  const data = await aiSample()
  for (const action of [() => stopRequests(data.run.runId), () => clearApiKeys()]) {
    const transport = vi.fn<typeof fetch>(async () => {
      await action()
      return response('responses', JSON.stringify({ ordinaryFacts: [], chatSummary: '迟到结果' }))
    })
    await expect(organizeMemory(command(data.run), () => true, transport)).rejects.toThrow()
    expect(transport).toHaveBeenCalledTimes(1)
    expect((await captureSave(data.run.runId)).draft!.compression).toBeUndefined()
  }
  const imported = await importSave(await inspectSave(await exportSave(data.run.runId)))
  const branch = await captureSave(imported.runId)
  expect((await buildContext(contextInput(branch, 'dialogue', crypto.randomUUID()))).plan.chatHistory).toHaveLength(5)
})
it('放弃已压缩的对话时一并撤销检查点内的摘要，已确认经历保持不变', async () => {
  const data = await aiSample()
  const candidate = await organizeMemory(command(data.run), () => true, async () => response('responses', JSON.stringify({ ordinaryFacts: [], chatSummary: '将被放弃的旧对话' })))
  const { run } = await applyMemory(command(data.run), candidate, () => true)
  const checkpoint = await createCheckpoint(command(run), '放弃前')
  await abandonInteraction(command(run), data.draft!.id, () => true)
  for (const runId of [run.runId, (await loadCheckpoint(checkpoint.id)).runId]) {
    const snapshot = await captureSave(runId)
    expect(snapshot.draft).toBeNull()
    expect(snapshot.facts.map(f => f.id)).toEqual(data.facts.map(f => f.id))
    expect(await exportSave(runId)).not.toContain('将被放弃的旧对话')
  }
})
it('整理资料超过输入预算时不发出收费请求', async () => {
  const data = await aiSample()
  const oversized = structuredClone(data)
  const template = oversized.history.find(row => row.kind === 'interaction')!
  oversized.history.push(...Array.from({ length: 70 }, () => ({ ...template, recordId: crypto.randomUUID(), factIds: [], messages: [], summary: '长'.repeat(4000) })))
  vi.spyOn(saves, 'captureSave').mockResolvedValueOnce(oversized)
  const transport = vi.fn<typeof fetch>()
  await expect(organizeMemory(command(data.run), () => true, transport)).rejects.toMatchObject({ code: 'AI_BUDGET_EXCEEDED' })
  expect(transport).not.toHaveBeenCalled()
  expect(await captureSave(data.run.runId)).toEqual(data)
})
