import { modelRefs } from '../../src/domain/modelRefs'
import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool, endMonth } from '../../src/application/month'
import { beginInteraction, chooseEvent, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { sendDialogue, fixedFallback } from '../../src/application/dialogue'
import { contextInput } from '../../src/application/context'
import { applyProposal, draftTarget, proposalPreview } from '../../src/domain/proposal'
import { chainDefinitions, type EventNodeId } from '../../src/domain/events'
import { eventActivities, eventOptions, windmillReview } from '../../src/content/events'
import type { RunState } from '../../src/domain/state'
import { closeGameDB } from '../../src/persistence/repository'
import { captureSave } from '../../src/persistence/saves'
import { closeSettingsDB, saveAiSettings } from '../../src/persistence/ai-settings'
import { exportSave, inspectSave, importSave } from '../../src/application/saves'
import { stopRequests } from '../../src/ai/requestLifetime'
import { protocolEvents, queryEvents, streamResponse } from '../fixtures/ai-streams'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
const summary = { op: 'replace', path: '/summary', value: '按本次对话确认节点经过，不自动奖励关系。' }
async function next(run: RunState) {
  run = await endMonth(command(run), () => true)
  run = await choosePolicy(command(run), 'considerate', () => true)
  return skipSchool(command(run), () => true)
}
async function ready(node: EventNodeId, priorChoices: string[] = []) {
  await saveAiSettings({ enabled: true, dialogue: { protocol: 'responses', endpointUrl: 'https://example.com/model', apiKey: 'fixture', model: 'fixture' }, settlement: { mode: 'inherit' }, clothing: { mode: 'inherit' } }, 0)
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'considerate', () => true); run = await skipSchool(command(run), () => true)
  const nodes = chainDefinitions[eventActivities[node].chainId].nodes
  for (const [index, id] of nodes.entries()) {
    if (id === node) break
    const choice = priorChoices[index] ?? ({ event_a1: 'a1_dismantle', event_a2: 'a2_square', event_b1: 'b1_voluntary', event_b2: 'b2_hold_hudson' } as Record<string, string>)[id]!
    run = (await beginInteraction(command(run), id, () => true)).run
    run = (await chooseEvent(command(run), run.pendingInteractionId!, choice, () => true)).run
    run = (await previewInteraction(command(run), run.pendingInteractionId!, () => true)).run
    const d = (await captureSave(run.runId)).draft!
    run = (await confirmInteraction(command(run), d.id, d.preview!.id, () => true)).run
    run = await next(run)
  }
  run = (await beginInteraction(command(run), node, () => true, 'ai')).run
  await sendDialogue(command(run), run.pendingInteractionId!, '我想先听清每个人的意思，再决定这次怎样参与。', () => true, () => {}, async () => streamResponse(protocolEvents('responses')))
  return captureSave(run.runId)
}
const outcomePatch = (data: Awaited<ReturnType<typeof ready>>, choice: string) => ({ op: 'add', path: '/eventOutcome', value: { outcome: eventOptions(data.run, data.draft!.event!.nodeId).find(o => o.id === choice)!.outcome, sourceMessageIds: data.draft!.messages.map(m => m.id) } })
async function settle(data: Awaited<ReturnType<typeof ready>>, patches: unknown[], correct = false) {
  let calls = 0
  await sendDialogue(command(data.run), data.draft!.id, null, () => true, () => {}, async (_, init) => {
    calls++
    if (correct && calls === 2) expect(String(init!.body)).toContain('INVALID_PROPOSAL')
    return streamResponse(calls <= (correct ? 2 : 1) ? queryEvents('responses', [{ id: 'same-call', name: 'submit_draft', arguments: JSON.stringify(modelRefs(data.history, data.draft).convert({ patches: correct && calls === 1 ? [summary] : patches })) }]) : protocolEvents('responses'))
  }, undefined, 'settle')
  return captureSave(data.run.runId)
}
beforeEach(async () => { vi.restoreAllMocks(); stopRequests(); await closeGameDB(); await closeSettingsDB(); await deleteDB('cherished-game'); await deleteDB('cherished-settings') })

it.each([
  ['event_a1', 'a1_dismantle'], ['event_a2', 'a2_square'], ['event_a3', 'a3_intermittent'],
  ['event_b1', 'b1_voluntary'], ['event_b2', 'b2_hold_hudson'], ['event_b3', 'b3_stop'],
] as const)('%s validates only its outcome and sources; preview/import/confirm retains exact facts without automatic rewards', async (node, choice) => {
  const data = await ready(node), op = outcomePatch(data, choice), draft = data.draft!
  expect(() => applyProposal({ patches: [summary] }, draft, data.facts)).toThrow()
  for (const value of [{ ...op.value, sourceMessageIds: [crypto.randomUUID()] }, { ...op.value, outcome: { ...op.value.outcome, nodeId: node === 'event_a1' ? 'event_a2' : 'event_a1' } }, { ...op.value, outcome: { ...op.value.outcome, nextNode: 'event_a3' } }]) expect(() => applyProposal({ patches: [{ ...op, value }, summary] }, draft, data.facts)).toThrow()
  for (const path of ['/jobPay', '/chains/windmill/status', '/items/-', '/completed', '/includeInKey', '/eventSummary/bond/jocelyn/-']) expect(() => applyProposal({ patches: [op, { op: 'add', path, value: true }, summary] }, draft, data.facts)).toThrow()
  await expect(chooseEvent(command(data.run), draft.id, choice, () => true)).rejects.toMatchObject({ code: 'PREVIEW_INVALID' })
  const schema = JSON.stringify(draftTarget(draft, '/eventOutcome'))
  expect(schema).toContain(node)
  for (const other of [...chainDefinitions.windmill.nodes, ...chainDefinitions.exchange.nodes].filter(id => id !== node)) expect(schema).not.toContain(other)
  const task = contextInput(data, 'settlement', crypto.randomUUID()).task
  expect(task.allowedResults.join(' ')).toContain(node)
  const opened = await settle(data, [op, summary], node === 'event_a1')
  expect(opened.run.chains).toEqual(data.run.chains); expect(opened.run.actionPoints).toBe(6)
  const copy = await captureSave((await importSave(await inspectSave(await exportSave(data.run.runId)))).runId)
  const intent = command(copy.run), d = copy.draft!
  const done = await confirmInteraction(intent, d.id, d.preview!.id, () => true)
  expect(done.run.chains[eventActivities[node].chainId].submitted.at(-1)!.outcome).toEqual(op.value.outcome)
  expect(done.run.actionPoints).toBe(5); expect(done.run.money).toBe(data.run.money); expect(done.run.inventory).toEqual(data.run.inventory)
  expect(done.run.relationships).toEqual(data.run.relationships)
  expect((await confirmInteraction(intent, d.id, d.preview!.id, () => true)).result).toEqual(done.result)
  const restored = await captureSave((await importSave(await inspectSave(await exportSave(done.run.runId)))).runId)
  expect(restored.run.chains).toEqual(done.run.chains)
  const history = restored.history.find(h => h.recordId === d.preview!.recordId)!
  expect(history).toMatchObject({ messages: draft.messages, settlement: { change: { eventOutcome: op.value } } })
  const { key, bond } = contextInput(restored, 'dialogue', crypto.randomUUID()).view.eventSummary
  const refs = modelRefs(restored.history), chain = restored.run.chains[eventActivities[node].chainId]
  expect(key).toEqual([])
  for (const who of ['jocelyn', 'hudson', 'berenice'] as const) {
    if (node.startsWith('event_a') === (who === 'jocelyn')) {
      expect(bond[who].map(text => Number(text.match(/recordId=(\d+);/)![1]))).toEqual(chain.submitted.map(row => refs.number('record', row.recordId)))
      expect(bond[who].at(-1)).toContain(summary.value)
    } else expect(bond[who]).toEqual([])
  }
  if (node === 'event_a3') expect(d.locationId).toBe('windmill_square')
  if (node === 'event_b3') expect(done.run.chains.exchange.status).toBe('completed')
})
it('B2 applies only proposed participant changes with Q49; unresolved B2 concerns cannot disappear in B3', async () => {
  const data = await ready('event_b2'), op = outcomePatch(data, 'b2_hold_hudson'), id = data.draft!.messages[1]!.id
  const opened = await settle(data, [op, { op: 'add', path: '/deltas/relationships/hudson', value: { delta: -99, sourceMessageIds: [id] } }, summary])
  const done = await confirmInteraction(command(opened.run), opened.draft!.id, opened.draft!.preview!.id, () => true)
  expect(done.run.relationships.hudson.affection).toBe(0); expect(done.run.relationships.berenice).toEqual(data.run.relationships.berenice)
  let run = await next(done.run); run = (await beginInteraction(command(run), 'event_b3', () => true, 'ai')).run
  await sendDialogue(command(run), run.pendingInteractionId!, '先谈之前未解决的时间问题。', () => true, () => {}, async () => streamResponse(protocolEvents('responses')))
  const third = await captureSave(run.runId), bad = outcomePatch(third, 'b3_stop')
  if (bad.value.outcome.nodeId !== 'event_b3') throw new Error('wrong fixture')
  bad.value.outcome.unresolved.hudson = null
  const proposal = applyProposal({ patches: [bad, summary] }, third.draft!, third.facts)
  expect(() => proposalPreview(third.run, third.draft!, proposal, third.facts, { id: crypto.randomUUID(), recordId: crypto.randomUUID(), factIds: [] }, third.run.revision, 1)).toThrow()
})
it.each(['event_a2', 'event_b2'] as const)('%s fallback replaces AI with its actual fixed choices; abandon spends nothing', async node => {
  const data = await ready(node), fixed = await fixedFallback(command(data.run), data.draft!.id, () => true)
  const replaced = await captureSave(data.run.runId)
  expect(replaced.draft!.messages.some(m => data.draft!.messages.some(old => old.id === m.id))).toBe(false)
  expect(replaced.draft!.event).toEqual({ nodeId: node, choice: null }); expect(replaced.draft!.mode).toBe('fixed')
  const selected = await chooseEvent(command(fixed.run), data.draft!.id, 'exit', () => true)
  const opened = await previewInteraction(command(selected.run), data.draft!.id, () => true), d = (await captureSave(data.run.runId)).draft!
  const done = await confirmInteraction(command(opened.run), d.id, d.preview!.id, () => true)
  expect(done.run.chains[eventActivities[node].chainId].status).toBe('exited'); expect(done.run.actionPoints).toBe(5)
  const started = await beginInteraction(command(done.run), 'talk_jocelyn', () => true, 'ai')
  const abandoned = await abandonInteraction(command(started.run), started.run.pendingInteractionId!, () => true)
  expect(abandoned.run.actionPoints).toBe(5); expect(abandoned.run.chains).toEqual(done.run.chains)
})
it('custom AI B1 time and responsibilities survive B2 fixed fallback, confirmation and export', async () => {
  const data = await ready('event_b1'), op = outcomePatch(data, 'b1_voluntary')
  if (op.value.outcome.nodeId !== 'event_b1') throw new Error('wrong fixture')
  op.value.outcome.timeBoundary = '下午四点结束，哈德森随即回家帮工'
  op.value.outcome.responsibilities = { daughter: '说明书况', hudson: '记录参与者', berenice: '登记收尾' }
  const opened = await settle(data, [op, summary])
  let run = (await confirmInteraction(command(opened.run), opened.draft!.id, opened.draft!.preview!.id, () => true)).run
  run = await next(run); run = (await beginInteraction(command(run), 'event_b2', () => true, 'ai')).run
  run = (await fixedFallback(command(run), run.pendingInteractionId!, () => true)).run
  const draft = (await captureSave(run.runId)).draft!
  const texts = [...draft.messages.map(m => m.text), ...eventOptions(run, 'event_b2').flatMap(o => o.lines.map(l => l[1]))].join(' ')
  expect(texts).toContain('下午四点'); expect(texts).not.toContain('三点'); expect(texts).not.toContain('我按约登记、收尾')
  expect(texts).toContain('你说明书况，哈德森记录参与者，我登记收尾')
  run = (await chooseEvent(command(run), draft.id, 'b2_observe', () => true)).run
  run = (await previewInteraction(command(run), draft.id, () => true)).run
  const preview = (await captureSave(run.runId)).draft!.preview!
  run = (await confirmInteraction(command(run), draft.id, preview.id, () => true)).run
  const copy = await captureSave((await importSave(await inspectSave(await exportSave(run.runId)))).runId)
  expect(copy.run.chains).toEqual(run.chains)
})
it.each([['stable', false, 'hurt'], ['unadjusted', true, 'trust']] as const)('A3 saves toy %s independently of promise %s and preserves it in review', async (toy, keptPromise, consequence) => {
  const data = await ready('event_a3'), op = outcomePatch(data, 'a3_stable')
  op.value.outcome = { nodeId: 'event_a3', mode: 'complete', toy, keptPromise, consequence }
  const opened = await settle(data, [op, summary])
  expect(opened.draft!.preview).not.toBeNull()
  const done = await confirmInteraction(command(opened.run), opened.draft!.id, opened.draft!.preview!.id, () => true)
  expect(done.run.chains.windmill.submitted[2]!.outcome).toEqual(op.value.outcome)
  expect(windmillReview(done.run)).toContain(toy === 'stable' ? '缓慢稳定' : '未完成调整')
  expect(windmillReview(done.run)).toContain(keptPromise ? '守约' : '违背')
})
it('a maximal B2 concern survives B3 fallback with a new boundary violation, without invented strong-retention cause', async () => {
  const data = await ready('event_b2'), op = outcomePatch(data, 'b2_hold_hudson')
  if (op.value.outcome.nodeId !== 'event_b2') throw new Error('wrong fixture')
  const old = '未及时收尾。'.repeat(166) + '迟到问题'
  expect(old).toHaveLength(1000)
  op.value.outcome.dissatisfaction.hudson = old
  const opened = await settle(data, [op, summary])
  let run = (await confirmInteraction(command(opened.run), opened.draft!.id, opened.draft!.preview!.id, () => true)).run
  run = await next(run); run = (await beginInteraction(command(run), 'event_b3', () => true, 'ai')).run
  run = (await fixedFallback(command(run), run.pendingInteractionId!, () => true)).run
  const d = (await captureSave(run.runId)).draft!
  expect(d.messages.map(m => m.text).join(' ')).not.toContain('上次你强留我')
  run = (await chooseEvent(command(run), d.id, 'b3_push_hudson', () => true)).run
  run = (await previewInteraction(command(run), d.id, () => true)).run
  const preview = (await captureSave(run.runId)).draft!.preview!
  const done = await confirmInteraction(command(run), d.id, preview.id, () => true)
  const result = done.run.chains.exchange.submitted[2]!.outcome
  expect(result).toMatchObject({ unresolved: { hudson: expect.stringContaining(old) }, crossedBoundaries: { hudson: true } })
  await inspectSave(await exportSave(done.run.runId))
})
