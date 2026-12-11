import { buildContext } from '../../src/ai/contextPlan'
import { modelRefs } from '../../src/domain/modelRefs'
import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, chooseExploration, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { sendDialogue, fixedFallback } from '../../src/application/dialogue'
import { returnToDialogue } from '../../src/application/settlement'
import { contextInput } from '../../src/application/context'
import { executeQuery } from '../../src/application/queries'
import { applyProposal, draftTarget } from '../../src/domain/proposal'
import type { RunState } from '../../src/domain/state'
import { closeGameDB, gameDB } from '../../src/persistence/repository'
import { captureSave, createCheckpoint } from '../../src/persistence/saves'
import { closeSettingsDB, saveAiSettings } from '../../src/persistence/ai-settings'
import { exportSave, inspectSave, importSave, loadCheckpoint } from '../../src/application/saves'
import { stopRequests } from '../../src/ai/requestLifetime'
import { protocolEvents, queryEvents, streamResponse } from '../fixtures/ai-streams'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
async function ready(activity: string, stress = 0, painting = 30) {
  await saveAiSettings({ enabled: true, dialogue: { protocol: 'responses', endpointUrl: 'https://example.com/dialogue', apiKey: 'fixture', model: 'dialogue' }, settlement: { mode: 'custom', config: { protocol: 'responses', endpointUrl: 'https://example.com/settlement', apiKey: 'fixture', model: 'settlement' } }, clothing: { mode: 'inherit' } }, 0)
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'considerate', () => true); run = await skipSchool(command(run), () => true)
  run.daughter.stress = stress; run.daughter.specialties.painting = painting
  await (await gameDB()).put('runs', run)
  run = (await beginInteraction(command(run), activity, () => true, 'ai')).run
  await sendDialogue(command(run), run.pendingInteractionId!, '我愿意认真完成这段活动。', () => true, () => {}, async () => streamResponse(protocolEvents('responses')))
  return captureSave(run.runId)
}
const summary = { op: 'replace', path: '/summary', value: '女儿认真完成了本次活动。' }
const pay = (id: string, amount: number) => ({ op: 'add', path: '/jobPay', value: { amount, sourceMessageIds: [id] } })
const delta = (id: string, path: string, amount: number) => ({ op: 'add', path, value: { delta: amount, sourceMessageIds: [id] } })
async function settle(run: RunState, patches: unknown[]) {
  const data = await captureSave(run.runId)
  let calls = 0
  await sendDialogue(command(run), run.pendingInteractionId!, null, () => true, () => {}, async url => {
    expect(String(url)).toBe('https://example.com/settlement')
    return streamResponse(++calls === 1 ? queryEvents('responses', [{ id: 'proposal', name: 'submit_draft', arguments: JSON.stringify(modelRefs(data.history, data.draft).convert({ patches })) }]) : protocolEvents('responses'))
  }, undefined, 'settle')
  return captureSave(run.runId)
}
beforeEach(async () => { vi.restoreAllMocks(); stopRequests(); await closeGameDB(); await closeSettingsDB(); await deleteDB('cherished-game'); await deleteDB('cherished-settings') })

it.each([
  ['work_market', 69, 999, 250, 250], ['work_market', 70, -1, 150, 120],
  ['work_library', 89, 999, 250, 200], ['work_library', 90, -1, 150, 90],
  ['work_sketch', 0, 999, 375, 375], ['work_sketch', 100, -1, 225, 135],
] as const)('%s pressure %s: clamp pay before pressure; fixed stress overrides proposal', async (activity, stress, amount, limited, earned) => {
  const data = await ready(activity, stress), id = data.draft!.messages[1]!.id
  const opened = await settle(data.run, [pay(id, amount), delta(id, '/deltas/state/stress', -10), delta(id, '/deltas/abilities/charm', 99), summary])
  expect(opened.run).toMatchObject({ money: data.run.money, actionPoints: 6, daughter: { stress } })
  expect(opened.draft!.preview!.change).toMatchObject({ target: 'ai', jobPay: { proposed: amount, limited, delta: earned, stress: { proposed: -10, after: Math.min(100, stress + 5) } } })
  expect(executeQuery(opened, 'query_data', { path: '/state/money' }, true)).toHaveProperty('draftTarget.path', '/jobPay')
  const intent = command(opened.run), done = await confirmInteraction(intent, opened.draft!.id, opened.draft!.preview!.id, () => true)
  expect(done.run.money).toBe(data.run.money + earned); expect(done.run.actionPoints).toBe(5)
  expect(done.run.daughter.stress).toBe(Math.min(100, stress + 5)); expect(done.run.daughter.abilities.charm).toBe(data.run.daughter.abilities.charm + 2)
  expect((await confirmInteraction(intent, opened.draft!.id, opened.draft!.preview!.id, () => true)).result).toEqual(done.result)
  const copy = await captureSave((await importSave(await inspectSave(await exportSave(data.run.runId)))).runId)
  expect(copy.run.daughter).toEqual(done.run.daughter); expect(copy.run.money).toBe(done.run.money)
})
it('missing work pay is a retryable business error; the same loop corrects it without spending twice', async () => {
  const data = await ready('work_market'), id = data.draft!.messages[1]!.id; let count = 0
  await sendDialogue(command(data.run), data.draft!.id, null, () => true, () => {}, async (_, init) => {
    count++
    if (count === 2) {
      expect(String(init!.body)).toContain('INVALID_PROPOSAL'); expect((await captureSave(data.run.runId)).draft!.preview).toBeNull()
    }
    return streamResponse(count < 3 ? queryEvents('responses', [{ id: 'same-call', name: 'submit_draft', arguments: JSON.stringify(modelRefs(data.history, data.draft).convert({ patches: count === 1 ? [summary] : [pay(id, 200), summary] })) }]) : protocolEvents('responses'))
  }, undefined, 'settle')
  const opened = await captureSave(data.run.runId)
  expect(count).toBe(3); expect(opened.draft!.proposalVersion).toBe(1); expect(opened.run.actionPoints).toBe(6)
  expect(opened.draft!.preview!.change).toMatchObject({ jobPay: { stress: { before: 0, after: 5, delta: 5 } } })
})
it.each(['work_market', 'explore_river'])('%s rejects unrelated NPCs, items, tasks, fees and false sources; sourced family links remain available', async activity => {
  const data = await ready(activity), id = data.draft!.messages[1]!.id, base = activity === 'work_market' ? [pay(id, 200)] : []
  for (const op of [pay(id, 200), delta(id, '/deltas/relationships/jocelyn', 10), { op: 'add', path: '/items/-', value: 'gift' }, { op: 'add', path: '/eventOutcome', value: {} }, { op: 'add', path: '/tasks/-', value: {} }, { op: 'add', path: '/cost', value: 0 }, { op: 'replace', path: '/jobPay/amount', value: 250 }]) expect(() => applyProposal({ patches: [...base, op, summary] }, data.draft!, [])).toThrow()
  expect(() => applyProposal({ patches: [...base, delta(crypto.randomUUID(), '/deltas/state/mood', 3), summary] }, data.draft!, [])).toThrow()
  expect(() => applyProposal({ patches: [...base, delta(id, '/deltas/relationships/parent', 5), summary] }, data.draft!, [])).toThrow()
  expect(applyProposal({ patches: [...base, delta(id, '/deltas/relationships/parent', 5), { op: 'add', path: '/facts/-', value: { text: '女儿记得家长一直支持她练习。', kind: 'relationship', subjectIds: ['parent', 'daughter'], sourceMessageIds: [id], knownBy: ['daughter'], disclosures: [] } }, summary] }, data.draft!, []).deltas.relationships.parent?.delta).toBe(5)
  const task = contextInput(data, 'dialogue', crypto.randomUUID()).task
  expect(task.participants).toEqual(['daughter'])
  if (activity === 'explore_river') {
    expect(executeQuery(data, 'query_data', { path: '/state/money' }, true)).not.toHaveProperty('draftTarget')
    expect(task.allowedResults.join(' ')).toContain('2 行动点')
    await expect(chooseExploration(command(data.run), data.draft!.id, 'observe_plants', () => true)).rejects.toMatchObject({ code: 'PREVIEW_INVALID' })
  } else { expect(task.allowedResults.join(' ')).toContain('150–250'); expect(executeQuery(data, 'query_data', { path: '/state/daughter/stress' }, true)).toHaveProperty('draftTarget.limits.fixedDelta', 5) }
})
it('exploration advances only on atomic human confirmation; opened proposal imports, retries and history stay complete', async () => {
  const data = await ready('explore_river'), id = data.draft!.messages[1]!.id
  const opened = await settle(data.run, [delta(id, '/deltas/abilities/perception', 50), delta(id, '/deltas/state/stress', -30), summary])
  expect(opened.run.explorationCursor).toBe(0); expect(opened.run.actionPoints).toBe(6)
  const restored = await captureSave((await importSave(await inspectSave(await exportSave(data.run.runId)))).runId)
  expect(restored.draft!.preview!.change).toEqual(opened.draft!.preview!.change)
  const intent = command(restored.run), add = IDBObjectStore.prototype.add
  const fail = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args) { if (this.name === 'history') throw new DOMException('quota', 'QuotaExceededError'); return add.apply(this, args) })
  await expect(confirmInteraction(intent, restored.draft!.id, restored.draft!.preview!.id, () => true)).rejects.toMatchObject({ code: 'STORAGE_FULL' })
  expect(await captureSave(restored.run.runId)).toEqual(restored)
  fail.mockRestore()
  const done = await confirmInteraction(intent, restored.draft!.id, restored.draft!.preview!.id, () => true)
  expect(done.run.actionPoints).toBe(4); expect(done.run.explorationCursor).toBe(1); expect(done.run.money).toBe(data.run.money)
  expect((await confirmInteraction(intent, restored.draft!.id, restored.draft!.preview!.id, () => true)).result).toEqual(done.result)
  const saved = await captureSave(done.run.runId), record = saved.history.find(r => r.kind === 'interaction')!
  expect(record).toMatchObject({ title: '河岸探索', messages: data.draft!.messages, summary: summary.value })
})
it.each(['work_library', 'explore_river'])('%s fixed fallback replaces AI candidate and snapshots, retaining the original fixed path', async activity => {
  const data = await ready(activity, 90), id = data.draft!.messages[1]!.id
  const opened = await settle(data.run, [...(activity.startsWith('work_') ? [pay(id, 999)] : []), delta(id, '/deltas/state/mood', 10), summary])
  const cp = await createCheckpoint(command(opened.run), '旧AI预览')
  const returned = await returnToDialogue(command(opened.run), data.draft!.id, () => true)
  const fixed = await fixedFallback(command(returned.run), data.draft!.id, () => true)
  const replaced = await captureSave(data.run.runId)
  expect(replaced.draft!.mode).toBe('fixed'); expect(replaced.draft!.proposal).toBeNull(); expect(replaced.draft!.messages.some(m => m.id === id)).toBe(false)
  expect((await captureSave((await loadCheckpoint(cp.id)).runId)).draft).toBeNull()
  let run = fixed.run
  if (activity === 'explore_river') run = (await chooseExploration(command(run), data.draft!.id, 'observe_plants', () => true)).run
  run = (await previewInteraction(command(run), data.draft!.id, () => true)).run
  const preview = (await captureSave(run.runId)).draft!.preview!
  const done = await confirmInteraction(command(run), data.draft!.id, preview.id, () => true)
  expect(done.run.daughter.mood).toBe(data.run.daughter.mood)
  if (activity === 'work_library') { expect(done.run.money).toBe(data.run.money + 120); expect(done.run.daughter.stress).toBe(95) }
  else { expect(done.run.explorationCursor).toBe(1); expect(done.run.daughter.abilities.perception).toBe(data.run.daughter.abilities.perception + 1) }
})
it('sketch still requires painting 30; abandoning AI exploration spends nothing and leaves the rotation unchanged', async () => {
  await expect(ready('work_sketch', 0, 29)).rejects.toMatchObject({ code: 'ACTIVITY_LOCKED' })
  const db = await gameDB(), run = (await db.getAll('runs'))[0]!
  const started = await beginInteraction(command(run), 'explore_river', () => true, 'ai')
  const done = await abandonInteraction(command(started.run), started.run.pendingInteractionId!, () => true)
  expect(done.run.actionPoints).toBe(6); expect(done.run.explorationCursor).toBe(0); expect(done.run.money).toBe(run.money)
})

it.each([true, false, undefined])('AI 探索总结由本次候选的 includeInKey=%s 决定，与事实独立', async decision => {
  const data = await ready('explore_river'), note = '下月还来看看这片芦苇。'
  const facts = decision === false ? [{ op: 'add', path: '/facts/-', value: { kind: 'promise', text: note, subjectIds: ['daughter'], knownBy: ['daughter'], sourceMessageIds: [data.draft!.messages[1]!.id], disclosures: [] } }] : []
  expect(draftTarget(data.draft!, '/proposal/includeInFamilyTalk')).toBeUndefined()
  expect(() => applyProposal({ patches: [summary, { op: 'add', path: '/includeInFamilyTalk', value: true }] }, data.draft!, data.facts)).toThrow()
  expect(draftTarget(data.draft!, '/proposal/includeInKey')).toMatchObject({ valueSchema: { type: 'boolean' } })
  const opened = await settle(data.run, [summary, ...facts, ...(decision === undefined ? [] : [{ op: 'add', path: '/includeInKey', value: decision }])])
  expect(contextInput(opened, 'dialogue', crypto.randomUUID()).view.eventSummary.key).toEqual([])
  await confirmInteraction(command(opened.run), opened.draft!.id, opened.draft!.preview!.id, () => true)
  const saved = await captureSave((await importSave(await inspectSave(await exportSave(opened.run.runId)))).runId)
  const input = contextInput(saved, 'dialogue', crypto.randomUUID()), { key, bond } = input.view.eventSummary
  expect(saved.history.some(r => r.kind === 'interaction' && r.summary === summary.value)).toBe(true)
  expect(bond).toEqual({ jocelyn: [], hudson: [], berenice: [] })
  if (decision) { expect(key).toHaveLength(1); expect(key[0]).toContain(summary.value); expect(input.marginalMemories?.join('')).not.toContain(summary.value) }
  else expect(key).toEqual([])
  if (decision === false) {
    const { plan } = await buildContext({ ...input, marginalMemories: [] })
    expect(plan.userTail).toContain('<core_facts>'); expect(plan.userTail).toContain(note)
    expect(plan.userPrelude).not.toContain(summary.value)
  }
})
