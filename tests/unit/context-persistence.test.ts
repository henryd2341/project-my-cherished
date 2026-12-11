import { modelRefs } from '../../src/domain/modelRefs'
import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, abandonInteraction, chooseExploration, chooseEvent, previewInteraction, confirmInteraction } from '../../src/application/interaction'
import { prepareNarrativeRequest, contextInput } from '../../src/application/context'
import { buildContext } from '../../src/ai/contextPlan'
import { escapePrompt } from '../../src/ai/worldTemplate'
import { captureSave, createCheckpoint } from '../../src/persistence/saves'
import * as saveRepository from '../../src/persistence/saves'
import { closeGameDB, gameDB } from '../../src/persistence/repository'
import { exportSave, inspectSave, importSave, loadCheckpoint } from '../../src/application/saves'
import type { RunState } from '../../src/domain/state'
import type { AiSettings } from '../../src/ai/settings'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
const settings: AiSettings = { enabled: true, dialogue: { protocol: 'responses', endpointUrl: 'https://example.com/v1/custom', apiKey: 'private-fixture', model: 'fixture-model' }, settlement: { mode: 'inherit' }, clothing: { mode: 'inherit' } }
const limits = { maxInputBytes: 128_000, maxOutputTokens: 512 }
async function ready() {
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'independent', () => true); run = await skipSchool(command(run), () => true)
  return (await beginInteraction(command(run), 'talk_parent', () => true)).run
}
beforeEach(async () => { vi.restoreAllMocks(); await closeGameDB(); await deleteDB('cherished-game') })

it('旧票11的裸进度和检查点首次读取即补默认值，不靠额外写入修复', async () => {
  const run = await ready(), db = await gameDB(), cp = await createCheckpoint(command(run), '旧版检查点')
  const old = structuredClone(run) as any
  delete old.contextActivation; delete old.narrationPreferences
  const draft = (await db.get('drafts', [run.runId, run.pendingInteractionId!]))!
  delete draft.context; await db.put('drafts', draft); await db.put('runs', old)
  cp.snapshot.run = old; delete cp.snapshot.draft!.context; await db.put('checkpoints', cp)
  for (const source of [await captureSave(run.runId), await captureSave(run.runId, cp.id)]) {
    const built = await buildContext(contextInput(source, 'dialogue', crypto.randomUUID()))
    expect(built.snapshot.ordinal).toBe(1); expect(source.run.narrationPreferences.customGuide).toBe('')
  }
  expect(await db.get('runs', run.runId)).toEqual(old)
  const prepared = await prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', settings, limits, () => true)
  expect(prepared.run.contextActivation.narrative.ordinal).toBe(1)
  expect((await abandonInteraction(command(prepared.run), draft.id, () => true)).run.contextActivation.narrative.ordinal).toBe(0)
})
it('服装上下文不借用叙事窗口、角色列表或活动任务', async () => {
  const data = await captureSave((await ready()).runId)
  data.draft!.messages.push({ id: crypto.randomUUID(), role: 'user', speakerId: 'parent', speakerName: '林', text: '乔斯琳和贝雷妮丝在风车广场', createdAt: 1 })
  const input = contextInput(data, 'clothing', crypto.randomUUID()), built = await buildContext(input)
  expect(input.messages).toEqual([]); expect(input.task.activity).not.toBe('聊聊今天')
  expect(built.snapshot.triggerWindow).toEqual({}); expect(built.snapshot.selectedBlockIds).toHaveLength(6)
  expect(built.plan.chatHistory).toEqual([])
})

it('只读预览/缺设置/预算不足/竖屏不推进；提交只保存最小快照，不含密钥或trace', async () => {
  const run = await ready(), before = await captureSave(run.runId)
  const preview = await buildContext(contextInput(before, 'dialogue', crypto.randomUUID()))
  expect(preview.snapshot.ordinal).toBe(1); expect(await captureSave(run.runId)).toEqual(before)
  await expect(prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', { ...settings, enabled: false }, limits, () => true)).rejects.toMatchObject({ code: 'AI_DISABLED' })
  await expect(prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', settings, { ...limits, maxInputBytes: 1 }, () => true)).rejects.toThrow('预算')
  await expect(prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', settings, limits, () => false)).rejects.toMatchObject({ code: 'LANDSCAPE_REQUIRED' })
  expect(await captureSave(run.runId)).toEqual(before)
  const prepared = await prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', settings, limits, () => true)
  const saved = await captureSave(run.runId)
  expect(saved.run.contextActivation.narrative).toEqual(prepared.snapshot.cursorAfter); expect(saved.run.contextActivation.clothing.ordinal).toBe(0)
  expect(saved.draft!.context!.requests).toEqual([{ group: 'dialogue', activation: prepared.snapshot }])
  for (const forbidden of ['private-fixture', 'activationTrace', 'systemPrefix', 'maxOutputTokens']) expect(JSON.stringify(saved)).not.toContain(forbidden)
})
it('刷新后同一逻辑请求续接/重生成不计轮；新结算共享叙事流，服装预览独立', async () => {
  let run = await ready(); const id = crypto.randomUUID(), firstCommand = command(run)
  const first = await prepareNarrativeRequest(firstCommand, id, 'dialogue', settings, limits, () => true); run = first.run
  await closeGameDB()
  const repeated = await prepareNarrativeRequest(firstCommand, id, 'dialogue', settings, limits, () => true)
  expect(repeated.snapshot).toEqual(first.snapshot); expect(repeated.plan).toEqual(first.plan)
  const retry = await prepareNarrativeRequest(command(run), id, 'dialogue', settings, limits, () => true); run = retry.run
  expect(retry.snapshot.ordinal).toBe(1)
  const second = await prepareNarrativeRequest(command(run), crypto.randomUUID(), 'settlement', settings, limits, () => true)
  expect(second.snapshot.ordinal).toBe(2)
  const data = await captureSave(run.runId), clothing = await buildContext(contextInput(data, 'clothing', crypto.randomUUID()))
  expect(clothing.snapshot.ordinal).toBe(1); expect(data.run.contextActivation.narrative.ordinal).toBe(2)
  await expect(prepareNarrativeRequest(command(second.run), id, 'dialogue', settings, limits, () => true)).rejects.toThrow('旧请求')
})
it('检查点/便携分支重建并重绑请求，放弃回到入口游标且同run旧快照同步撤销', async () => {
  const run = await ready(), prepared = await prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', settings, limits, () => true)
  const cp = await createCheckpoint(command(prepared.run), '请求已准备')
  const text = await exportSave(run.runId), parsed = await inspectSave(text), branch = await importSave(parsed)
  const branchData = await captureSave(branch.runId), branchRequest = branchData.draft!.context!.requests[0]!
  expect(branchRequest.activation.contextRequestId).not.toBe(prepared.snapshot.contextRequestId)
  const rebuilt = await buildContext(contextInput(branchData, 'dialogue', branchRequest.activation.contextRequestId))
  expect(rebuilt.plan).toEqual(prepared.plan); expect(rebuilt.snapshot.ordinal).toBe(1)
  const abandoned = await abandonInteraction(command(prepared.run), run.pendingInteractionId!, () => true)
  expect(abandoned.run.contextActivation.narrative.ordinal).toBe(0)
  expect((await loadCheckpoint(cp.id)).contextActivation.narrative.ordinal).toBe(0)
  expect((await captureSave(branch.runId)).run.contextActivation.narrative.ordinal).toBe(1)
  const invalid = structuredClone(parsed); invalid.draft!.context!.requests[0]!.activation.selectedBlockIds = []
  await expect(inspectSave(JSON.stringify(invalid))).rejects.toThrow('激活快照')
  const wrongExpiry = structuredClone(parsed); wrongExpiry.run.contextActivation.narrative.blocks.character_jocelyn_carter = { adhereThrough: 900, cooldownThrough: 900 }
  await expect(inspectSave(JSON.stringify(wrongExpiry))).rejects.toThrow('期限')
})
it('原子写入失败与陈旧CAS不消耗轮次；回执不能复用于另一逻辑请求', async () => {
  const run = await ready(), before = await captureSave(run.runId), original = IDBObjectStore.prototype.put
  const fail = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) { if (this.name === 'runs') throw new DOMException('full', 'QuotaExceededError'); return original.apply(this, args) })
  await expect(prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', settings, limits, () => true)).rejects.toMatchObject({ code: 'STORAGE_FULL' })
  fail.mockRestore(); expect(await captureSave(run.runId)).toEqual(before)
  const firstCommand = command(run)
  await prepareNarrativeRequest(firstCommand, crypto.randomUUID(), 'dialogue', settings, limits, () => true)
  await expect(prepareNarrativeRequest(command(run), crypto.randomUUID(), 'dialogue', settings, limits, () => true)).rejects.toMatchObject({ code: 'STALE_REVISION' })
  await expect(prepareNarrativeRequest(firstCommand, crypto.randomUUID(), 'dialogue', settings, limits, () => true)).rejects.toThrow('命令标识')
  expect((await (await gameDB()).get('runs', run.runId))!.contextActivation.narrative.ordinal).toBe(1)
})
it('旧回执重试准备期间另一页面开始新请求，拒绝把旧上下文用于发送', async () => {
  const run = await ready(), firstCommand = command(run), id = crypto.randomUUID()
  const first = await prepareNarrativeRequest(firstCommand, id, 'dialogue', settings, limits, () => true)
  let release!: () => void, captured!: () => void
  const gate = new Promise<void>(resolve => { release = resolve }), capturedSignal = new Promise<void>(resolve => { captured = resolve })
  const read = saveRepository.captureSave
  vi.spyOn(saveRepository, 'captureSave').mockImplementationOnce(async (...args) => { const snapshot = await read(...args); captured(); await gate; return snapshot })
  const stale = prepareNarrativeRequest(firstCommand, id, 'dialogue', settings, limits, () => true)
  const rejected = expect(stale).rejects.toMatchObject({ code: 'STALE_REVISION' })
  await capturedSignal
  const next = await prepareNarrativeRequest(command(first.run), crypto.randomUUID(), 'settlement', settings, limits, () => true)
  release(); await rejected
  expect((await captureSave(run.runId)).run.revision).toBe(next.run.revision)
  expect(next.snapshot.ordinal).toBe(2)
})
it('固定小风车只进入乔斯琳的羁绊；未激活角色块时不复制到女儿块', async () => {
  let run = await ready()
  run = (await abandonInteraction(command(run), run.pendingInteractionId!, () => true)).run
  run = (await beginInteraction(command(run), 'event_a1', () => true)).run
  run = (await chooseEvent(command(run), run.pendingInteractionId!, 'a1_observe', () => true)).run
  run = (await previewInteraction(command(run), run.pendingInteractionId!, () => true)).run
  const draft = (await captureSave(run.runId)).draft!
  run = (await confirmInteraction(command(run), draft.id, draft.preview!.id, () => true)).run
  const data = await captureSave(run.runId), input = contextInput(data, 'dialogue', crypto.randomUUID()), built = await buildContext(input)
  const event = data.history.find(row => row.kind === 'interaction')!
  const { bond, key } = input.view.eventSummary
  expect(key).toEqual([]); expect(bond.hudson).toEqual([]); expect(bond.berenice).toEqual([])
  expect(bond.jocelyn).toHaveLength(1)
  expect(bond.jocelyn[0]).toContain('recordId=' + modelRefs(data.history).number('record', event.recordId))
  expect(bond.jocelyn[0]).toContain('knownBy=daughter,jocelyn'); expect(bond.jocelyn[0]).toContain(event.summary)
  expect(built.plan.userPrelude).not.toContain(escapePrompt(bond.jocelyn[0]!))
  expect(built.snapshot.selectedBlockIds).not.toContain('character_jocelyn_carter')
})

it.each(['talk_parent', 'talk_jocelyn', 'work_market', 'explore_river'] as const)('普通固定活动 %s 确认后只保存历史，不进重要经历', async activity => {
  let run = await ready()
  run = (await abandonInteraction(command(run), run.pendingInteractionId!, () => true)).run
  run = (await beginInteraction(command(run), activity, () => true)).run
  if (activity === 'explore_river') run = (await chooseExploration(command(run), run.pendingInteractionId!, 'observe_plants', () => true)).run
  run = (await previewInteraction(command(run), run.pendingInteractionId!, () => true)).run
  const draft = (await captureSave(run.runId)).draft!
  await confirmInteraction(command(run), draft.id, draft.preview!.id, () => true)
  const data = await captureSave(run.runId), input = contextInput(data, 'dialogue', crypto.randomUUID())
  expect(data.history.find(r => r.recordId === draft.preview!.recordId)?.kind).toBe('interaction')
  expect(input.view.eventSummary).toMatchObject({ key: [], bond: { jocelyn: [], hudson: [], berenice: [] } })
  expect(input.view.eventSummary.familyTalk).toEqual([])
})
