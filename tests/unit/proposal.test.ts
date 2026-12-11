import { beforeEach, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction } from '../../src/application/interaction'
import { closeGameDB, readDraft } from '../../src/persistence/repository'
import { applyProposal, normalizeProposal, ProposalError } from '../../src/domain/proposal'
import type { RunState } from '../../src/domain/state'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
async function ready(activity = 'talk_parent') {
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'considerate', () => true); run = await skipSchool(command(run), () => true)
  run = (await beginInteraction(command(run), activity, () => true)).run
  return { run, draft: (await readDraft(run.runId, run.pendingInteractionId!))! }
}
const summary = { op: 'replace', path: '/summary', value: '彼此认真倾听。' }
const add = (path: string, delta: number, id: string) => ({ op: 'add', path, value: { delta, sourceMessageIds: [id] } })
beforeEach(async () => { await closeGameDB(); await deleteDB('cherished-game') })

it('each full batch starts empty; considerate and total clamping happen once without touching input or state', async () => {
  const { run, draft } = await ready(), original = structuredClone(run), id = draft.messages[0]!.id
  const input = { patches: [add('/deltas/relationships/parent', 10, id), add('/deltas/abilities/charm', 99, id), summary] }
  const saved = structuredClone(input), first = applyProposal(input, draft, [])
  expect(normalizeProposal(run, draft, first).values).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'parent', proposed: 10, limited: 10, adjusted: 12, delta: 12 }), expect.objectContaining({ key: 'charm', proposed: 99, limited: 2 })]))
  const second = applyProposal({ patches: [add('/deltas/relationships/parent', 5, id), summary] }, draft, [])
  expect(second.deltas.abilities).toEqual({}); expect(normalizeProposal(run, draft, second).values[0]!.delta).toBe(6)
  run.daughter.parentBond = 998
  expect(normalizeProposal(run, draft, first).values.find(v => v.key === 'parent')).toMatchObject({ before: 998, after: 1000, delta: 2 })
  expect(input).toEqual(saved); expect({ ...run, daughter: { ...run.daughter, parentBond: original.daughter.parentBond } }).toEqual(original)
})
it('ordered tests and editable text work; failed operations leave no partial proposal', async () => {
  const { draft } = await ready(), id = draft.messages[0]!.id
  const patches = [add('/deltas/state/mood', 5, id), { op: 'test', path: '/deltas/state/mood/delta', value: 5 }, summary, { op: 'replace', path: '/summary', value: '修正后的摘要' }]
  expect(applyProposal({ patches }, draft, []).summary).toBe('修正后的摘要')
  expect(() => applyProposal({ patches: [...patches, { op: 'test', path: '/summary', value: '错误' }] }, draft, [])).toThrow(ProposalError)
  expect(applyProposal({ patches: [summary] }, draft, []).deltas.state).toEqual({})
})
it('strict path, operation, value, provenance and size boundaries', async () => {
  const { draft } = await ready(), id = draft.messages[0]!.id, valid = add('/deltas/state/mood', 5, id)
  const invalid = [
    { patches: [valid, valid, summary] }, { patches: [valid, { op: 'replace', path: '/deltas/state/mood/delta', value: 8 }, summary] },
    ...['remove', 'move', 'copy', 'increment'].map(op => ({ patches: [{ op, path: '/summary', value: '' }] })),
    ...['', '/', '/deltas', '/deltas/state', '/deltas/state/__proto__', '/deltas/state/constructor', '/deltas/state/prototype', '/deltas/state/mo~2od', '/state/money', '/jobPay', '/eventOutcome', '/facts/0'].map(path => ({ patches: [{ op: 'add', path, value: {} }, summary] })),
    { patches: [{ ...valid, extra: true }, summary] }, { patches: [{ ...valid, value: { ...valid.value, extra: true } }, summary] },
    { patches: [add('/deltas/state/mood', 1.2, id), summary] }, { patches: [add('/deltas/state/mood', NaN, id), summary] },
    { patches: [add('/deltas/state/mood', 2, crypto.randomUUID()), summary] }, { patches: [summary], confirmed: true },
    { patches: Array.from({ length: 65 }, () => summary) }, { patches: [{ ...summary, value: '中'.repeat(22000) }] },
    { patches: [JSON.parse('{"op":"add","path":"/personalityUpdate","value":{"__proto__":{}}}'), summary] },
  ]
  for (const input of invalid) expect(() => applyProposal(input, draft, []), JSON.stringify(input)).toThrow(ProposalError)
})
it('NPC changes stay scoped; parent changes need a sourced family relationship fact', async () => {
  const { draft } = await ready('talk_jocelyn'), id = draft.messages[0]!.id
  expect(() => applyProposal({ patches: [add('/deltas/relationships/hudson', 5, id), summary] }, draft, [])).toThrow(ProposalError)
  expect(() => applyProposal({ patches: [add('/deltas/relationships/parent', 5, id), summary] }, draft, [])).toThrow(ProposalError)
  const fact = { text: '女儿向乔斯琳提到家长一直陪她练习。', kind: 'relationship', subjectIds: ['parent', 'daughter'], sourceMessageIds: [id], knownBy: ['daughter', 'jocelyn'], disclosures: [] }
  expect(applyProposal({ patches: [add('/deltas/relationships/parent', 5, id), { op: 'add', path: '/facts/-', value: fact }, summary] }, draft, []).facts).toHaveLength(1)
  expect(() => applyProposal({ patches: [{ op: 'add', path: '/facts/-', value: { ...fact, knownBy: ['parent'] } }, summary] }, draft, [])).toThrow(ProposalError)
})
it('negative clamp keeps facts; personality stays a sourced current description even near its size limit', async () => {
  const { run, draft } = await ready(), id = draft.messages[0]!.id
  run.daughter.parentBond = 0
  run.daughter.personality = '原'.repeat(1999)
  const revised = run.daughter.personality.slice(0, -1) + '新'
  const proposal = applyProposal({ patches: [add('/deltas/relationships/parent', -99, id), { op: 'add', path: '/personalityUpdate', value: { text: revised, sourceMessageIds: [id] } }, summary] }, draft, [])
  const change = normalizeProposal(run, draft, proposal)
  expect(change.values[0]).toMatchObject({ proposed: -99, limited: -20, adjusted: -20, delta: 0 })
  expect(change.personality).toMatchObject({ before: run.daughter.personality, after: revised, sourceMessageIds: [id] })
  expect(() => applyProposal({ patches: [{ op: 'add', path: '/relationshipNotes/-', value: { target: 'parent', text: revised, sourceMessageIds: [id] } }, summary] }, draft, [])).toThrow(ProposalError)
})
