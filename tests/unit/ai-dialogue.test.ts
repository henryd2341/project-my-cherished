import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, previewInteraction } from '../../src/application/interaction'
import { sendDialogue, regenerateReply, fixedFallback, saveGuide } from '../../src/application/dialogue'
import { stopRequests } from '../../src/ai/requestLifetime'
import { closeGameDB } from '../../src/persistence/repository'
import { captureSave, createCheckpoint } from '../../src/persistence/saves'
import { closeSettingsDB, saveAiSettings } from '../../src/persistence/ai-settings'
import { exportSave, inspectSave, importSave, loadCheckpoint } from '../../src/application/saves'
import type { RunState } from '../../src/domain/state'
import { protocolEvents, streamResponse, type Protocol } from '../fixtures/ai-streams'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
const settings = (protocol: Protocol) => ({ enabled: true, dialogue: { protocol, endpointUrl: 'https://example.com/v1/test', apiKey: 'fixture-secret', model: 'fixture-model' }, settlement: { mode: 'inherit' }, clothing: { mode: 'inherit' } })
async function ready(protocol: Protocol = 'chat-completions') {
  await saveAiSettings(settings(protocol), 0)
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'independent', () => true); run = await skipSchool(command(run), () => true)
  return (await beginInteraction(command(run), 'talk_parent', () => true, 'ai')).run
}
beforeEach(async () => { vi.restoreAllMocks(); stopRequests(); await closeGameDB(); await closeSettingsDB(); await deleteDB('cherished-game'); await deleteDB('cherished-settings') })
it('进场旁白不算已完成回合，不能重生成或直接结算', async () => {
  const run = await ready(), id = run.pendingInteractionId!, before = await captureSave(run.runId), transport = vi.fn<typeof fetch>()
  expect(before.draft!.messages).toMatchObject([{role:'assistant', speakerId:'narrator'}])
  await expect(regenerateReply(command(run), id, () => true)).rejects.toMatchObject({code:'AI_RESPONSE_INVALID'})
  await expect(sendDialogue(command(run), id, null, () => true, () => {}, transport, undefined, 'settle')).rejects.toMatchObject({code:'AI_INCOMPLETE'})
  expect(transport).not.toHaveBeenCalled()
  expect(await captureSave(run.runId)).toEqual(before)
})
it('以玩家消息开头的旧存档能续聊，不倒插开场或改写首轮窗口', async () => {
  const run = await ready(), legacy = JSON.parse(await exportSave(run.runId))
  legacy.draft.messages = []
  const branch = await importSave(await inspectSave(JSON.stringify(legacy)))
  await sendDialogue(command(branch), branch.pendingInteractionId!, '我回来了。', () => true, () => {}, async () => streamResponse(protocolEvents('chat-completions')))
  const { draft } = await captureSave(branch.runId)
  expect(draft!.messages.map(m => m.role)).toEqual(['user', 'assistant'])
  expect(draft!.context!.requests[0]!.activation.triggerWindow).toEqual({ currentUserMessageId: draft!.messages[0]!.id })
})
for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) it(`${protocol}: input first, complete only, multi-turn and portable restore`, async () => {
  let run = await ready(protocol), calls = 0
  const transport: typeof fetch = async (_, init) => {
    calls++; const data = await captureSave(run.runId)
    expect(data.draft!.messages.at(-1)!.role).toBe('user')
    const body = JSON.parse(String(init!.body)), wire = body.input ?? body.messages
    const opening = data.draft!.messages[0]!
    expect(wire.filter((m: {role: string; content: unknown}) => m.role === 'assistant' && JSON.stringify(m.content).includes(opening.text))).toHaveLength(1)
    return streamResponse(protocolEvents(protocol))
  }
  await sendDialogue(command(run), run.pendingInteractionId!, '今天怎么样？', () => true, () => {}, transport)
  let data = await captureSave(run.runId); run = data.run
  expect(data.draft!.messages.slice(1).map(m => m.text)).toEqual(['今天怎么样？', '测试'])
  await sendDialogue(command(run), run.pendingInteractionId!, '然后呢？', () => true, () => {}, transport)
  data = await captureSave(run.runId)
  expect(calls).toBe(2); expect(data.run.actionPoints).toBe(run.actionPoints); expect(data.run.contextActivation.narrative.ordinal).toBe(2)
  const branch = await importSave(await inspectSave(await exportSave(run.runId)))
  expect((await captureSave(branch.runId)).draft!.messages).toEqual(data.draft!.messages)
  await expect(previewInteraction(command(data.run), data.draft!.id, () => true)).rejects.toMatchObject({ code: 'PREVIEW_INVALID' })
})
it('input write failure sends zero requests; disabled config retains input for manual recovery', async () => {
  const run = await ready(), put = IDBObjectStore.prototype.put
  const failure = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) { if (this.name === 'drafts') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, args) })
  const transport = vi.fn(async () => streamResponse(protocolEvents('chat-completions')))
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '不要丢失', () => true, () => {}, transport)).rejects.toMatchObject({ code: 'STORAGE_FULL' })
  failure.mockRestore(); expect(transport).not.toHaveBeenCalled(); expect((await captureSave(run.runId)).draft!.messages).toHaveLength(1)
  await saveAiSettings({ ...settings('responses'), enabled: false }, 1)
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '不要丢失', () => true, () => {}, transport)).rejects.toMatchObject({ code: 'AI_DISABLED' })
  expect(transport).not.toHaveBeenCalled(); expect((await captureSave(run.runId)).draft!.messages[1]!.text).toBe('不要丢失')
})
for (const action of ['settings', 'guide', 'fallback', 'branch', 'checkpoint', 'abandon'] as const) it(`${action}: late response cannot persist into changed interaction`, async () => {
  const run = await ready()
  let release!: () => void, entered!: () => void
  const gate = new Promise<void>(resolve => { release = resolve }), requested = new Promise<void>(resolve => { entered = resolve })
  const sending = sendDialogue(command(run), run.pendingInteractionId!, '等待中的原文', () => true, () => {}, async () => { entered(); await gate; return streamResponse(protocolEvents('chat-completions')) })
  const rejected = expect(sending).rejects.toBeTruthy()
  await requested; const data = await captureSave(run.runId)
  if (action === 'settings') await saveAiSettings(settings('responses'), 1)
  if (action === 'guide') await saveGuide(command(data.run), data.draft!.id, '请简短回应')
  if (action === 'fallback') await fixedFallback(command(data.run), data.draft!.id, () => true)
  if (action === 'branch') { const branch = await importSave(await inspectSave(await exportSave(run.runId))); expect((await captureSave(branch.runId)).draft!.messages).toHaveLength(2) }
  if (action === 'checkpoint') { const cp = await createCheckpoint(command(data.run), '请求进行中'); await loadCheckpoint(cp.id) }
  if (action === 'abandon') { const { abandonInteraction } = await import('../../src/application/interaction'); await abandonInteraction(command(data.run), data.draft!.id, () => true) }
  release(); await rejected
  expect((await captureSave(run.runId)).draft?.messages.some(m => m.text === '测试')).not.toBe(true)
})
for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) it(`${protocol}: truncated output is never complete; retry has no extra activation`, async () => {
  const run = await ready(protocol)
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '你好', () => true, () => {}, async () => streamResponse(protocolEvents(protocol, 'length')))).rejects.toMatchObject({ code: 'AI_TRUNCATED' })
  let data = await captureSave(run.runId)
  expect(data.draft!.messages).toHaveLength(2)
  await closeGameDB()
  await sendDialogue(command(data.run), data.draft!.id, null, () => true, () => {}, async () => streamResponse(protocolEvents(protocol)))
  data = await captureSave(run.runId)
  expect(data.draft!.messages).toHaveLength(3); expect(data.run.contextActivation.narrative.ordinal).toBe(1)
})
it('stop discards partial; manual retry reuses activation; regeneration never revives revoked reply or checkpoint', async () => {
  let run = await ready()
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '乔斯琳', () => true, text => { if (text) stopRequests() }, async () => streamResponse(protocolEvents('chat-completions')))).rejects.toMatchObject({ code: 'REQUEST_CANCELLED' })
  let data = await captureSave(run.runId); run = data.run
  expect(data.draft!.messages.slice(1).map(m => m.text)).toEqual(['乔斯琳']); expect(run.contextActivation.narrative.ordinal).toBe(1)
  await sendDialogue(command(run), data.draft!.id, null, () => true, () => {}, async () => streamResponse(protocolEvents('chat-completions')))
  data = await captureSave(run.runId); run = data.run
  const cp = await createCheckpoint(command(run), '成功回复')
  await regenerateReply(command(run), data.draft!.id, () => true)
  data = await captureSave(run.runId)
  expect(data.draft!.messages).toHaveLength(2)
  await expect(sendDialogue(command(data.run), data.draft!.id, null, () => true, () => {}, async () => { throw new Error('offline') })).rejects.toBeTruthy()
  expect((await captureSave(run.runId)).run.contextActivation.narrative.ordinal).toBe(1)
  const branch = await loadCheckpoint(cp.id)
  expect((await captureSave(branch.runId)).draft!.messages).toHaveLength(2)
  data = await captureSave(run.runId)
  await fixedFallback(command(data.run), data.draft!.id, () => true)
  data = await captureSave(run.runId)
  expect(data.draft!.mode).toBe('fixed'); expect(data.run.contextActivation.narrative.ordinal).toBe(0)
  expect(data.draft!.messages.some(m => m.text === '乔斯琳')).toBe(false)
  expect((await captureSave((await loadCheckpoint(cp.id)).runId)).draft).toBeNull()
})
