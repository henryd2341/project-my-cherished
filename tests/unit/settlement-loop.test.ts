import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createPinia, setActivePinia } from 'pinia'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { sendDialogue, regenerateReply } from '../../src/application/dialogue'
import { returnToDialogue } from '../../src/application/settlement'
import { executeQuery } from '../../src/application/queries'
import { captureSave, createCheckpoint } from '../../src/persistence/saves'
import { closeGameDB, clearCandidates } from '../../src/persistence/repository'
import { closeSettingsDB, saveAiSettings } from '../../src/persistence/ai-settings'
import * as aiSettingsRepository from '../../src/persistence/ai-settings'
import { exportSave, inspectSave, importSave, loadCheckpoint } from '../../src/application/saves'
import { useGameStore } from '../../src/application/store'
import { stopRequests } from '../../src/ai/requestLifetime'
import { applyProposal, draftTarget } from '../../src/domain/proposal'
import { contextInput } from '../../src/application/context'
import { projectPrompt } from '../../src/ai/promptView'
import type { RunState } from '../../src/domain/state'
import { protocolEvents, queryEvents, streamResponse, type Protocol } from '../fixtures/ai-streams'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
const settings = (protocol: Protocol) => ({ enabled: true, dialogue: { protocol, endpointUrl: 'https://example.com/test', apiKey: 'fixture-secret', model: 'fixture-model' }, settlement: { mode: 'inherit' }, clothing: { mode: 'inherit' } })
async function ready(protocol: Protocol = 'chat-completions') {
  await saveAiSettings(settings(protocol), 0)
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'considerate', () => true); run = await skipSchool(command(run), () => true)
  run = (await beginInteraction(command(run), 'talk_parent', () => true, 'ai')).run
  await sendDialogue(command(run), run.pendingInteractionId!, '今天我愿意认真听你说话。', () => true, () => {}, async () => streamResponse(protocolEvents(protocol)))
  return captureSave(run.runId)
}
const summary = { op: 'replace', path: '/summary', value: '家长与女儿认真倾听彼此。' }
const input = (messageId: number, delta = 5) => ({ patches: [
  { op: 'add', path: '/deltas/relationships/parent', value: { delta, sourceMessageIds: [messageId] } },
  { op: 'add', path: '/facts/-', value: { text: '家长与女儿认真倾听彼此。', kind: 'relationship', subjectIds: ['parent', 'daughter'], sourceMessageIds: [messageId], knownBy: ['parent', 'daughter'], disclosures: [] } }, summary,
] })
const call = (id: string, value: unknown) => ({ id, name: 'submit_draft', arguments: JSON.stringify(value) })
const settle = (run: RunState, transport: typeof fetch) => sendDialogue(command(run), run.pendingInteractionId!, null, () => true, () => {}, transport, undefined, 'settle')
it.each([true, false])('第十六次工具提交成功=%s：无工具收尾不能替代有效候选', async success => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!
  let requests = 0
  const operation = settle(data.run, async (_, init) => {
    requests++
    if (requests < 16) return streamResponse(queryEvents('chat-completions', [{ id: `query-${requests}`, name: 'query_data', arguments: '{"path":"/proposal"}' }]))
    if (requests === 16) return streamResponse(queryEvents('chat-completions', [call('final-submit', success ? input(id) : { patches: [] })]))
    expect(JSON.parse(String(init!.body)).tool_choice).toBe('none')
    return streamResponse(protocolEvents('chat-completions'))
  })
  if (success) await operation; else await expect(operation).rejects.toMatchObject({ code: 'PREVIEW_INVALID' })
  const saved = await captureSave(data.run.runId)
  expect(requests).toBe(17); expect(saved.run.actionPoints).toBe(data.run.actionPoints)
  expect(saved.draft!.stage).toBe(success ? 'preview' : 'dialogue')
  if (success) expect(saved.draft!.settlementTrace!.requests).toBe(17)
  else expect(saved.draft!.proposal).toBeNull()
})
beforeEach(async () => { vi.restoreAllMocks(); stopRequests(); await closeGameDB(); await closeSettingsDB(); await deleteDB('cherished-game'); await deleteDB('cherished-settings') })

for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) it(`${protocol}: +10 then full +5 and duplicate receipt; normal end opens preview, manual confirm pays once`, async () => {
  const data = await ready(protocol), id = data.draft!.messages[1]!.modelNo!, bodies: any[] = [], previous = structuredClone(data.run)
  let interim: Awaited<ReturnType<typeof captureSave>> | undefined, interimError: unknown
  await settle(data.run, async (_, init) => {
    bodies.push(JSON.parse(init!.body as string))
    if (bodies.length === 1) {
      return streamResponse(queryEvents(protocol, [call('first', input(id, 10)), call('second', input(id, 5)), call('second', input(id, 5)), { id: 'query', name: 'query_data', arguments: '{"path":"/preview"}' }]))
    }
    interim = await captureSave(data.run.runId)
    try { await confirmInteraction(command(interim.run), interim.draft!.id, interim.draft!.preview!.id, () => true) } catch (error) { interimError = error }
    return streamResponse(protocolEvents(protocol))
  })
  expect(JSON.stringify(bodies[0])).toContain('submit_draft'); expect(JSON.stringify(bodies[0])).toContain(`[messageId=${id}`); expect(JSON.stringify(bodies[0])).not.toContain(data.draft!.messages[1]!.id)
  expect(interim!.draft!.stage).toBe('dialogue'); expect(interim!.draft!.proposalVersion).toBe(2)
  expect(interim!.run.daughter).toEqual(previous.daughter); expect(interim!.run.actionPoints).toBe(previous.actionPoints)
  expect(interimError).toMatchObject({ code: 'PREVIEW_INVALID' })
  const opened = await captureSave(data.run.runId), preview = opened.draft!.preview!
  expect(opened.draft!.stage).toBe('preview'); expect(opened.draft!.messages).toEqual(data.draft!.messages)
  expect(preview.change).toMatchObject({ target: 'ai', values: [{ proposed: 5, delta: 6 }] })
  expect(opened.run.contextActivation.narrative.ordinal).toBe(2)
  expect(opened.draft!.context!.requests[1]!.activation.triggerWindow).toEqual(opened.draft!.context!.requests[0]!.activation.triggerWindow)
  const trace = opened.draft!.settlementTrace!
  expect(trace.calls[1]!.result).toBe(trace.calls[2]!.result); expect(JSON.stringify(bodies[1])).toContain('unconfirmed')
  if (protocol !== 'chat-completions') expect(JSON.stringify(bodies[1])).toContain('opaque-fixture')
  const intent = command(opened.run), done = await confirmInteraction(intent, opened.draft!.id, preview.id, () => true)
  expect(done.run.daughter.parentBond).toBe(previous.daughter.parentBond + 6); expect(done.run.actionPoints).toBe(previous.actionPoints - 1)
  expect((await confirmInteraction(intent, opened.draft!.id, preview.id, () => true)).result).toEqual(done.result)
  const saved = await captureSave(data.run.runId)
  expect(saved.facts).toHaveLength(1); expect(saved.draft).toBeNull(); expect(saved.history.find(r => r.kind === 'interaction')).toMatchObject({ kind: 'interaction', messages: data.draft!.messages, summary: preview.summary })
  const branch = await importSave(await inspectSave(await exportSave(data.run.runId)))
  expect((await captureSave(branch.runId)).run.daughter).toEqual(done.run.daughter)
})
for (const failure of ['bad-last-submit', 'budget', 'truncation', 'conflict', 'no-submit'] as const) it(`${failure}: no earlier candidate can be confirmed or recovered`, async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let requests = 0, checkpointId: string | undefined
  const operation = settle(data.run, async () => {
    requests++
    if (failure === 'no-submit') return streamResponse(protocolEvents('chat-completions'))
    if (requests === 1) return streamResponse(queryEvents('chat-completions', [call('first', input(id))]))
    const interim = await captureSave(data.run.runId)
    if (!checkpointId) checkpointId = (await createCheckpoint(command(interim.run), '中间候选')).id
    if (failure === 'truncation') return streamResponse(protocolEvents('chat-completions', 'length'))
    if (failure === 'conflict') return streamResponse(queryEvents('chat-completions', [call('first', input(id, 10)), call('first', input(id, 5))]))
    if (failure === 'bad-last-submit' && requests === 3) return streamResponse(protocolEvents('chat-completions'))
    return streamResponse(queryEvents('chat-completions', [call(`bad-${requests}`, { patches: [{ op: 'replace', path: '/money', value: 999 }] })]))
  })
  await expect(operation).rejects.toBeTruthy()
  const current = await captureSave(data.run.runId)
  expect(current.draft!.proposal).toBeNull(); expect(current.draft!.preview).toBeNull(); expect(current.draft!.stage).toBe('dialogue')
  expect(current.draft!.messages).toEqual(data.draft!.messages); expect(current.run.daughter).toEqual(data.run.daughter)
  if (checkpointId) expect((await captureSave((await loadCheckpoint(checkpointId)).runId)).draft!.preview).toBeNull()
})
it('business errors are corrected in the same loop; failed batch does not write a partial candidate', async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let count = 0
  await settle(data.run, async (_, init) => {
    count++
    if (count === 1) return streamResponse(queryEvents('chat-completions', [call('bad', { patches: [...input(id).patches, { op: 'test', path: '/summary', value: '错误' }] })]))
    if (count === 2) {
      expect(JSON.stringify(JSON.parse(init!.body as string))).toContain('PATCH_TEST_FAILED')
      const current = await captureSave(data.run.runId); expect(current.draft!.proposalVersion).toBe(0); expect(current.draft!.preview).toBeNull()
      return streamResponse(queryEvents('chat-completions', [call('bad', input(id))]))
    }
    return streamResponse(protocolEvents('chat-completions'))
  })
  expect(count).toBe(3); expect((await captureSave(data.run.runId)).draft!.stage).toBe('preview')
})
it('query permissions expose absent editable targets but never grant derived or other NPC writes', async () => {
  const data = await ready()
  expect(executeQuery(data, 'query_data', { path: '/proposal' })).toMatchObject({ ok: false })
  expect(executeQuery(data, 'query_data', { path: '/proposal' }, true)).toMatchObject({ source: 'unconfirmed', value: null, nextSubmissionBase: 'empty' })
  expect(executeQuery(data, 'query_data', { path: '/proposal/deltas/relationships/parent' }, true)).toMatchObject({ type: 'absent', draftTarget: { path: '/deltas/relationships/parent', limits: { proposal: [-20, 20] } } })
  expect(executeQuery(data, 'query_data', { path: '/runtime/daughter/attachment/value' }, true)).toHaveProperty('draftTarget')
  for (const path of ['/runtime/npc/jocelyn/love', '/runtime/npc/jocelyn/relationship', '/runtime/daughter/abilities/charm/grade', '/runtime/daughter/abilities/charm/id']) expect(executeQuery(data, 'query_data', { path }, true)).not.toHaveProperty('draftTarget')
})
it('opened preview roundtrips with new IDs and recomputed values; return-chat revokes snapshots and allows another turn', async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let count = 0
  await settle(data.run, async () => streamResponse(++count === 1 ? queryEvents('chat-completions', [call('ok', input(id))]) : protocolEvents('chat-completions')))
  const opened = await captureSave(data.run.runId), cp = await createCheckpoint(command(opened.run), '已开放预览'), portable = await inspectSave(await exportSave(data.run.runId))
  if (portable.draft!.preview!.change.target !== 'ai') throw new Error('missing')
  portable.draft!.preview!.change.values[0]!.after += 10; portable.draft!.preview!.change.values[0]!.delta += 10
  const branch = await importSave(portable), copy = await captureSave(branch.runId)
  expect(copy.draft!.preview!.id).not.toBe(opened.draft!.preview!.id)
  expect(copy.draft!.preview!.change).toEqual(opened.draft!.preview!.change)
  await confirmInteraction(command(copy.run), copy.draft!.id, copy.draft!.preview!.id, () => true)
  const returned = await returnToDialogue(command(opened.run), opened.draft!.id, () => true)
  expect((await captureSave((await loadCheckpoint(cp.id)).runId)).draft!.preview).toBeNull()
  await sendDialogue(command(returned.run), opened.draft!.id, '我想再澄清一下', () => true, () => {}, async () => streamResponse(protocolEvents('chat-completions')))
  await exportSave(opened.run.runId)
})
for (const action of ['stop', 'refresh', 'settings', 'import', 'abandon'] as const) it(`${action}: completed tool then blocked continuation clears intermediate proposal and snapshot without losing chat`, async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let count = 0, entered!: () => void, release!: () => void
  const waiting = new Promise<void>(r => { entered = r }), gate = new Promise<void>(r => { release = r })
  const operation = settle(data.run, async () => {
    if (++count === 1) return streamResponse(queryEvents('chat-completions', [call('ok', input(id))]))
    entered(); await gate; return streamResponse(protocolEvents('chat-completions'))
  })
  const rejected = expect(operation).rejects.toBeTruthy()
  await waiting
  const interim = await captureSave(data.run.runId), cp = await createCheckpoint(command(interim.run), '生成途中')
  expect(interim.draft!.preview).not.toBeNull()
  if (action === 'stop') stopRequests(data.run.runId)
  if (action === 'refresh') { stopRequests(); setActivePinia(createPinia()); await useGameStore().refresh() }
  if (action === 'settings') await saveAiSettings(settings('responses'), 1)
  if (action === 'import') await importSave(await inspectSave(await exportSave(data.run.runId)))
  if (action === 'abandon') await abandonInteraction(command(interim.run), interim.draft!.id, () => true)
  release(); await rejected
  const current = await captureSave(data.run.runId)
  expect(current.draft?.preview ?? null).toBeNull(); expect(current.run.actionPoints).toBe(data.run.actionPoints)
  expect(current.commandReceipts.some(r => r.result?.kind === 'preview')).toBe(false)
  expect((await inspectSave(await exportSave(current.run.runId))).commandReceipts.some(r => r.result?.kind === 'preview')).toBe(false)
  expect((await captureSave((await loadCheckpoint(cp.id)).runId)).draft?.preview ?? null).toBeNull()
})
it('personality remains old until confirmation; regeneration removes obsolete settlement activation', async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let count = 0
  const value = input(id); value.patches.push({ op: 'add', path: '/personalityUpdate', value: { text: data.run.daughter.personality + '开始愿意停下来听家长解释。', sourceMessageIds: [id] } } as any)
  await settle(data.run, async () => streamResponse(++count === 1 ? queryEvents('chat-completions', [call('ok', value)]) : protocolEvents('chat-completions')))
  const opened = await captureSave(data.run.runId)
  expect(projectPrompt(opened.run, opened.garments[0]!, opened.history, opened.facts).daughter.personality).toBe(data.run.daughter.personality)
  const branch = await importSave(await inspectSave(await exportSave(data.run.runId))), copy = await captureSave(branch.runId)
  const done = await confirmInteraction(command(copy.run), copy.draft!.id, copy.draft!.preview!.id, () => true), saved = await captureSave(done.run.runId)
  expect(projectPrompt(saved.run, saved.garments[0]!, saved.history, saved.facts).daughter.personality).toContain('开始愿意停下来听家长解释。')
  const returned = await returnToDialogue(command(opened.run), opened.draft!.id, () => true)
  await regenerateReply(command(returned.run), opened.draft!.id, () => true)
  await exportSave(opened.run.runId)
  expect((await captureSave(opened.run.runId)).draft!.context!.requests.map(r => r.group)).toEqual(['dialogue'])
})
it('old-operation cleanup cannot clear a newer retry candidate sharing the same logical context', async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let count = 0
  await settle(data.run, async () => streamResponse(++count === 1 ? queryEvents('chat-completions', [call('ok', input(id))]) : protocolEvents('chat-completions')))
  const opened = await captureSave(data.run.runId)
  await clearCandidates(data.run.runId, data.draft!.id, crypto.randomUUID())
  expect((await captureSave(data.run.runId)).draft!.preview).toEqual(opened.draft!.preview)
})
it('a delayed settings check cannot revoke a newer operation that already uses the new settings', async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!
  async function complete(run: RunState) { let calls = 0; await settle(run, async () => streamResponse(++calls === 1 ? queryEvents('chat-completions', [call('ok', input(id))]) : protocolEvents('chat-completions'))) }
  await complete(data.run)
  let entered!: () => void, release!: () => void
  const waiting = new Promise<void>(r => { entered = r }), gate = new Promise<void>(r => { release = r })
  const load = aiSettingsRepository.loadAiSettings
  vi.spyOn(aiSettingsRepository, 'loadAiSettings').mockImplementationOnce(async () => { entered(); await gate; return load() })
  setActivePinia(createPinia()); const store = useGameStore(), reading = store.refresh()
  await waiting
  await saveAiSettings(settings('chat-completions'), 1)
  await complete((await captureSave(data.run.runId)).run)
  const latest = await captureSave(data.run.runId)
  release(); await reading
  expect((await captureSave(data.run.runId)).draft!.preview).toEqual(latest.draft!.preview)
  expect(store.draft!.preview).toEqual(latest.draft!.preview)
})
for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) it(`${protocol}: same response wire ID with different arguments stops before second write`, async () => {
  const data = await ready(protocol), id = data.draft!.messages[1]!.modelNo!
  await expect(settle(data.run, async () => streamResponse(queryEvents(protocol, [call('same-wire-id', input(id, 10)), call('same-wire-id', input(id, 5))])))).rejects.toMatchObject({ code: 'TOOL_CALL_CONFLICT' })
  const current = await captureSave(data.run.runId)
  expect(current.draft!.proposalVersion).toBe(1); expect(current.draft!.preview).toBeNull(); expect(current.run.daughter).toEqual(data.run.daughter)
})
it('failed final history write rolls back facts, resource cost, changes and draft deletion; same intent retries once', async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let count = 0
  await settle(data.run, async () => streamResponse(++count === 1 ? queryEvents('chat-completions', [call('ok', input(id))]) : protocolEvents('chat-completions')))
  const opened = await captureSave(data.run.runId), intent = command(opened.run), add = IDBObjectStore.prototype.add
  const fault = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args) { if (this.name === 'facts') throw new DOMException('fixture full', 'QuotaExceededError'); return add.apply(this, args) })
  await expect(confirmInteraction(intent, opened.draft!.id, opened.draft!.preview!.id, () => true)).rejects.toMatchObject({ code: 'STORAGE_FULL' })
  fault.mockRestore()
  expect(await captureSave(data.run.runId)).toEqual(opened)
  const done = await confirmInteraction(intent, opened.draft!.id, opened.draft!.preview!.id, () => true)
  expect(done.run.actionPoints).toBe(5); expect((await captureSave(data.run.runId)).facts).toHaveLength(1)
})
it('configuration saved but candidate cleanup denied: truthful error, stale confirmation rejected, export cannot revive it', async () => {
  const data = await ready(), id = data.draft!.messages[1]!.modelNo!; let count = 0
  await settle(data.run, async () => streamResponse(++count === 1 ? queryEvents('chat-completions', [call('ok', input(id))]) : protocolEvents('chat-completions')))
  const opened = await captureSave(data.run.runId), put = IDBObjectStore.prototype.put
  const fault = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) { if (this.name === 'drafts') throw new DOMException('fixture full', 'QuotaExceededError'); return put.apply(this, args) })
  await expect(saveAiSettings(settings('responses'), 1)).rejects.toThrow('模型设置已保存')
  fault.mockRestore()
  await expect(confirmInteraction(command(opened.run), opened.draft!.id, opened.draft!.preview!.id, () => true)).rejects.toMatchObject({ code: 'PREVIEW_INVALID' })
  expect((await inspectSave(await exportSave(data.run.runId))).draft!.preview).toBeNull()
  setActivePinia(createPinia()); await useGameStore().refresh()
  expect((await captureSave(data.run.runId)).draft!.preview).toBeNull()
})

it.each(['family', 'key', 'false', 'omit'] as const)('亲子总结只收录到明确选择的栏：%s', async choice => {
  const data = await ready('responses'), selections = choice === 'omit' ? [] : [{ op: 'add', path: choice === 'key' ? '/includeInKey' : '/includeInFamilyTalk', value: choice !== 'false' }]
  const both = ['/includeInKey', '/includeInFamilyTalk'].map(path => ({ op: 'add', path, value: true }))
  expect(() => applyProposal({ patches: [...both, summary] }, data.draft!, [])).toThrow('只选一栏')
  expect(draftTarget(data.draft!, '/proposal/includeInFamilyTalk')?.valueSchema).toMatchObject({ type: 'boolean' })
  const patches = [...selections, summary]
  let calls = 0
  await settle(data.run, async () => streamResponse(++calls === 1 ? queryEvents('responses', [call('archive', { patches })]) : protocolEvents('responses')))
  const opened = await captureSave(data.run.runId)
  expect(contextInput(opened, 'dialogue', crypto.randomUUID()).view.eventSummary).toMatchObject({ familyTalk: [], key: [] })
  await confirmInteraction(command(opened.run), opened.draft!.id, opened.draft!.preview!.id, () => true)
  const restored = await captureSave((await importSave(await inspectSave(await exportSave(opened.run.runId)))).runId)
  const { familyTalk, key } = contextInput(restored, 'dialogue', crypto.randomUUID()).view.eventSummary
  expect(familyTalk).toEqual(choice === 'family' ? [expect.stringContaining(summary.value)] : [])
  expect(key).toEqual(choice === 'key' ? [expect.stringContaining(summary.value)] : [])
  expect(restored.history.some(row => row.kind === 'interaction' && row.summary === summary.value)).toBe(true)
})
