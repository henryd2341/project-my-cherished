import { modelRefs } from '../../src/domain/modelRefs'
import { beforeEach, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, abandonInteraction } from '../../src/application/interaction'
import { sendDialogue, regenerateReply } from '../../src/application/dialogue'
import { captureSave, createCheckpoint } from '../../src/persistence/saves'
import { closeGameDB, gameDB } from '../../src/persistence/repository'
import { closeSettingsDB, saveAiSettings } from '../../src/persistence/ai-settings'
import { exportSave, inspectSave, importSave, loadCheckpoint } from '../../src/application/saves'
import { stopRequests } from '../../src/ai/requestLifetime'
import { messageSchema } from '../../src/domain/interaction'
import { buildContext, contextMessages } from '../../src/ai/contextPlan'
import { contextInput, prepareNarrativeRequest } from '../../src/application/context'
import { queryTools, executeQuery } from '../../src/application/queries'
import { loadAiSettings } from '../../src/persistence/ai-settings'
import type { RunState } from '../../src/domain/state'
import { protocolEvents, queryEvents, streamResponse, type Protocol } from '../fixtures/ai-streams'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
async function ready(protocol: Protocol) {
  await saveAiSettings({ enabled: true, dialogue: { protocol, endpointUrl: 'https://example.com/test', apiKey: 'fixture-secret', model: 'fixture-model' }, settlement: { mode: 'inherit' }, clothing: { mode: 'inherit' } }, 0)
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'independent', () => true); run = await skipSchool(command(run), () => true)
  return (await beginInteraction(command(run), 'talk_parent', () => true, 'ai')).run
}
beforeEach(async () => { stopRequests(); await closeGameDB(); await closeSettingsDB(); await deleteDB('cherished-game'); await deleteDB('cherished-settings') })
for (const protocol of ['chat-completions', 'responses', 'anthropic-messages'] as const) it(`${protocol}: mixed complete errors -> native results and opaque -> corrected lookup -> fourth request success`, async () => {
  const run = await ready(protocol), snapshot = await captureSave(run.runId), origin = snapshot.history.find(r => r.kind === 'origin')!
  const bodies: any[] = []
  await sendDialogue(command(run), run.pendingInteractionId!, '读一下入学原文', () => true, () => {}, async (_, init) => {
    bodies.push(JSON.parse(init!.body as string))
    if (bodies.length === 1) return streamResponse(queryEvents(protocol, [
      { id: 'bad-name', name: 'unknown_tool', arguments: '{}' },
      { id: 'bad-json', name: 'query_data', arguments: '{' },
      { id: 'bad-schema', name: 'query_data', arguments: '{"path":4}' },
    ]))
    if (bodies.length === 2) return streamResponse(queryEvents(protocol, [{ id: 'good', name: 'read_history', arguments: JSON.stringify({ recordId: modelRefs(snapshot.history).number('record', origin.recordId) }) }]))
    if (bodies.length === 3) return streamResponse(queryEvents(protocol, [{ id: 'value', name: 'query_data', arguments: '{"path":"/runtime/npc/jocelyn/love"}' }]))
    return streamResponse(protocolEvents(protocol))
  })
  expect(bodies).toHaveLength(4)
  const base = protocol === 'responses' ? bodies[0].input : bodies[0].messages
  for (const body of bodies.slice(1)) {
    expect((protocol === 'responses' ? body.input : body.messages).slice(0, base.length)).toEqual(base)
    expect(body.instructions ?? body.system).toEqual(bodies[0].instructions ?? bodies[0].system)
  }
  const second = JSON.stringify(bodies[1])
  expect(second).toContain('UNKNOWN_TOOL'); expect(second).toContain('INVALID_ARGUMENT')
  expect(second).toContain('retryableByModel'); expect(second).not.toContain('fixture-secret')
  if (protocol !== 'chat-completions') expect(second).toContain('opaque-fixture')
  if (protocol === 'anthropic-messages') expect(second).toContain('"is_error":true')
  const data = await captureSave(run.runId)
  expect(data.run.contextActivation.narrative.ordinal).toBe(1); expect(data.run.actionPoints).toBe(6)
  expect(data.draft!.messages.slice(1).map(m => m.text)).toEqual(['读一下入学原文', '测试'])
  const trace = (data.draft!.messages.at(-1)! as any).toolTrace
  expect(trace.requests).toBe(4); expect(trace.calls).toHaveLength(5)
  expect(new Set(trace.calls.map((call: any) => call.requestId)).size).toBe(3)
  const cp = await createCheckpoint(command(data.run), '工具回复')
  const restored = await importSave(await inspectSave(await exportSave(run.runId)))
  expect((await captureSave(restored.runId)).draft!.messages.at(-1)!).toEqual(data.draft!.messages.at(-1)!)
  await regenerateReply(command(data.run), data.draft!.id, () => true)
  expect(JSON.stringify((await captureSave((await loadCheckpoint(cp.id)).runId)).draft)).not.toContain('toolTrace')
})

const call = (id: string, path = '/state/money') => ({ id, name: 'query_data', arguments: JSON.stringify({ path }) })
it.each<Protocol>(['responses', 'anthropic-messages', 'chat-completions'])('%s: sixteen serial queries and a tool-disabled seventeenth request complete one player turn', async protocol => {
  const run = await ready(protocol), bodies: any[] = []
  await sendDialogue(command(run), run.pendingInteractionId!, '查完再回答。', () => true, () => {}, async (_, init) => {
    bodies.push(JSON.parse(String(init!.body)))
    return streamResponse(bodies.length <= 16 ? queryEvents(protocol, [call(`lookup-${bodies.length}`)]) : protocolEvents(protocol))
  })
  expect(bodies).toHaveLength(17)
  expect(bodies.slice(0, -1).every(body => (body.tool_choice?.type ?? body.tool_choice) !== 'none')).toBe(true)
  const last = bodies.at(-1)
  expect(last.tool_choice?.type ?? last.tool_choice).toBe('none')
  for (let i = 1; i <= 16; i++) expect(JSON.stringify(last.input ?? last.messages)).toContain(`lookup-${i}`)
  const { draft, run: saved } = await captureSave(run.runId)
  expect(draft!.messages.at(-1)!.text).toBe('测试')
  const trace = draft!.messages.at(-1)!.toolTrace!
  expect(trace.requests).toBe(17); expect(trace.calls.map(call => call.request)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1))
  expect(saved.contextActivation.narrative.ordinal).toBe(1)
  expect((await inspectSave(await exportSave(run.runId))).draft!.messages.at(-1)!.toolTrace).toEqual(trace)
})
it('a tool call in the final text-only request stops; manual retry has a fresh tool budget but reuses WORLD activation', async () => {
  const run = await ready('responses'); let requests = 0
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '继续查询', () => true, () => {}, async () => {
    requests++; return streamResponse(queryEvents('responses', [call(`call-${requests}`)]))
  })).rejects.toMatchObject({ code: 'AI_BUDGET_EXCEEDED' })
  expect(requests).toBe(17)
  const data = await captureSave(run.runId)
  expect(data.draft!.messages).toHaveLength(2); expect(data.run.contextActivation.narrative.ordinal).toBe(1)
  await sendDialogue(command(data.run), data.draft!.id, null, () => true, () => {}, async () => {
    requests++; return streamResponse(requests === 18 ? queryEvents('responses', [call('retry')]) : protocolEvents('responses'))
  })
  const saved = await captureSave(run.runId)
  expect(requests).toBe(19); expect(saved.run.contextActivation.narrative.ordinal).toBe(1)
  expect(saved.draft!.messages.at(-1)!.toolTrace).toMatchObject({ requests: 2, calls: [{ request: 1 }] })
})
for (const count of [16, 17]) it(`${count} calls: failures and duplicates count toward the sixteen-call limit`, async () => {
  const run = await ready('chat-completions'); let requests = 0, executed = 0
  const sending = sendDialogue(command(run), run.pendingInteractionId!, '查询', () => true, () => {}, async (_, init) => {
    requests++
    if (requests === 2) expect(JSON.parse(String(init!.body)).tool_choice).toBe('none')
    return streamResponse(requests === 1 ? queryEvents('chat-completions', Array.from({ length: count }, (_, i) => i % 2 ? call('same') : { id: `bad-${i}`, name: 'bad_tool', arguments: '{}' })) : protocolEvents('chat-completions'))
  }, undefined, 'reply', progress => { if (progress) executed = progress.calls.length })
  if (count === 17) await expect(sending).rejects.toMatchObject({ code: 'AI_BUDGET_EXCEEDED' }); else await sending
  expect(executed).toBe(16); expect(requests).toBe(count === 17 ? 1 : 2)
  const data = await captureSave(run.runId)
  expect(data.draft!.messages).toHaveLength(count === 17 ? 2 : 3)
  if (count === 16) expect(data.draft!.messages.at(-1)!.toolTrace!.calls).toHaveLength(16)
  expect(data.run.actionPoints).toBe(run.actionPoints)
})
it('same call ID with different arguments stops before the conflicting call or next request', async () => {
  const run = await ready('anthropic-messages'); let requests = 0, executed = 0
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '查询', () => true, () => {}, async () => {
    requests++; return streamResponse(queryEvents('anthropic-messages', [call('same'), call('same', '/state/actionPoints')]))
  }, undefined, 'reply', progress => { if (progress) executed = progress.calls.length })).rejects.toMatchObject({ code: 'TOOL_CALL_CONFLICT' })
  expect(requests).toBe(1); expect(executed).toBe(1)
})
for (const action of ['stop', 'portrait'] as const) it(`${action} between serial tools prevents remaining tools and continuation`, async () => {
  const run = await ready('chat-completions'); let requests = 0, executed = 0, landscape = true
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '查询', () => landscape, () => {}, async () => {
    requests++; return streamResponse(queryEvents('chat-completions', [call('first'), call('second')]))
  }, undefined, 'reply', progress => {
    if (!progress) return
    executed = progress.calls.length
    if (executed === 1) { if (action === 'stop') stopRequests(); else landscape = false }
  })).rejects.toBeTruthy()
  expect(requests).toBe(1); expect(executed).toBe(1)
  expect((await captureSave(run.runId)).draft!.messages).toHaveLength(2)
})
for (const failure of ['network', 'eof'] as const) it(`${failure} on continuation terminates without automatic retry or durable partial trace`, async () => {
  const run = await ready('responses'); let requests = 0
  await expect(sendDialogue(command(run), run.pendingInteractionId!, '查询', () => true, () => {}, async () => {
    requests++
    if (requests === 1) return streamResponse(queryEvents('responses', [call('first')]))
    if (failure === 'network') throw new Error('offline')
    return streamResponse(queryEvents('responses', [call('incomplete')]).slice(0, -1))
  })).rejects.toBeTruthy()
  expect(requests).toBe(2); expect(JSON.stringify((await captureSave(run.runId)).draft)).not.toContain('toolTrace')
})
it('trace schema rejects over-budget records and traces on player messages', () => {
  const message = { id: crypto.randomUUID(), role: 'user', speakerId: 'parent', speakerName: '林', text: '输入', createdAt: 1 }
  expect(messageSchema.safeParse({ ...message, toolTrace: { requests: 1, calls: [] } }).success).toBe(false)
  expect(messageSchema.safeParse({ ...message, role: 'assistant', speakerId: 'narrator', toolTrace: { requests: 5, calls: [] } }).success).toBe(false)
})
for (const shape of ['deep', 'wide']) it(`${shape} invalid parameters remain correctable without making the completed save unexportable`, async () => {
  const run = await ready('chat-completions'); let requests = 0
  let input: unknown = 'leaf'
  if (shape === 'deep') for (let i = 0; i < 36; i++) input = { nested: input }
  else input = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`k${i}`, 0]))
  await sendDialogue(command(run), run.pendingInteractionId!, '修正参数后继续', () => true, () => {}, async () => {
    requests++
    return streamResponse(requests === 1 ? queryEvents('chat-completions', [{ id: 'bad-input', name: 'unknown_tool', arguments: JSON.stringify(input) }]) : protocolEvents('chat-completions'))
  })
  const branch = await importSave(await inspectSave(await exportSave(run.runId)))
  const trace = (await captureSave(branch.runId)).draft!.messages.at(-1)!.toolTrace!
  expect(JSON.parse(trace.calls[0]!.input as string)).toEqual(input)
  expect(requests).toBe(2)
})
it('native tool definition input budget is checked before WORLD activation is saved', async () => {
  const run = await ready('chat-completions'), data = await captureSave(run.runId), id = crypto.randomUUID()
  const built = await buildContext(contextInput(data, 'dialogue', id, queryTools))
  const oldBytes = new TextEncoder().encode(JSON.stringify({ system: built.plan.systemPrefix, messages: contextMessages(built.plan) })).length
  await expect(prepareNarrativeRequest(command(run), id, 'dialogue', (await loadAiSettings()).settings, { maxInputBytes: oldBytes + 1, maxOutputTokens: 2048 }, () => true, queryTools)).rejects.toMatchObject({ code: 'AI_CONFIG_INVALID' })
  expect((await captureSave(run.runId)).run.contextActivation.narrative.ordinal).toBe(0)
})

it('短号在重生成、放弃和导入分支中不转借；保留玩家原文里的 UUID', async () => {
  let run = await ready('responses')
  const original = (await captureSave(run.runId)).history.find(row => row.kind === 'origin')!
  const send = (text: string | null) => sendDialogue(command(run), run.pendingInteractionId!, text, () => true, () => {}, async () => streamResponse(protocolEvents('responses')))
  await send(original.recordId)
  const first = await captureSave(run.runId), [, player, removed] = first.draft!.messages
  const before = modelRefs(first.history, first.draft)
  const recordNo = before.number('record', original.recordId)
  const number = removed!.modelNo!
  expect(executeQuery(first, 'read_history', { recordId: recordNo }, false, before)).toMatchObject({ ok: true, recordId: recordNo })
  expect(executeQuery(first, 'read_history', { recordId: original.recordId }, false, before)).toMatchObject({ ok: false })
  const system = await buildContext(contextInput(first, 'settlement', crypto.randomUUID()))
  expect(system.plan.chatHistory[1]!.content).toContain(original.recordId)
  run = (await regenerateReply(command(first.run), first.draft!.id, () => true)).run
  await send(null)
  let data = await captureSave(run.runId)
  expect(data.draft!.messages[1]).toEqual(player)
  expect(data.draft!.messages.at(-1)!.modelNo).toBeGreaterThan(number)
  expect(() => modelRefs(data.history, data.draft).uuid('message', number)).toThrow('已撤销')
  const branch = await importSave(await inspectSave(await exportSave(run.runId)))
  data = await captureSave(branch.runId)
  const retained = modelRefs(data.history, data.draft)
  expect(retained.uuid('record', recordNo)).toBe(original.recordId)
  expect(retained.uuid('message', player!.modelNo!)).toBe(player!.id)
  const high = data.run.lastMessageNo!
  run = (await abandonInteraction(command(data.run), data.draft!.id, () => true)).run
  run = (await beginInteraction(command(run), 'talk_parent', () => true, 'ai')).run
  await send('重新开始。')
  data = await captureSave(run.runId)
  expect(data.draft!.messages[1]!.modelNo).toBeGreaterThan(high)
  expect(() => modelRefs(data.history, data.draft).uuid('message', player!.modelNo!)).toThrow('已撤销')
})

it('旧版无短号进度第一次写入和撤销时，旧检查点也保留被撤销号码', async () => {
  let run = await ready('chat-completions')
  const id = run.pendingInteractionId!, transport = async () => streamResponse(protocolEvents('chat-completions'))
  await sendDialogue(command(run), id, '旧版消息', () => true, () => {}, transport)
  const data = await captureSave(run.runId), db = await gameDB()
  delete data.run.lastMessageNo; data.draft!.messages.forEach(m => delete m.modelNo)
  await db.put('runs', data.run); await db.put('drafts', data.draft!)
  const cp = await createCheckpoint(command(data.run), '旧检查点')
  const oldNo = modelRefs(data.history, data.draft).number('message', data.draft!.messages.at(-1)!.id)
  await regenerateReply(command(data.run), id, () => true)
  run = await loadCheckpoint(cp.id)
  await sendDialogue(command(run), run.pendingInteractionId!, null, () => true, () => {}, transport)
  const restored = await captureSave(run.runId)
  expect(restored.draft!.messages.at(-1)!.modelNo).toBeGreaterThan(oldNo)
  expect(() => modelRefs(restored.history, restored.draft).uuid('message', oldNo)).toThrow('已撤销')
})
