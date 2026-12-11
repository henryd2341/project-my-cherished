import { beforeEach, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, previewInteraction, confirmInteraction } from '../../src/application/interaction'
import { captureSave } from '../../src/persistence/saves'
import { closeGameDB } from '../../src/persistence/repository'
import { executeQuery, parsePointer } from '../../src/application/queries'
import type { RunState } from '../../src/domain/state'

const command = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
async function ready() {
  let run = await createFamily(command(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
  run = await choosePolicy(command(run), 'independent', () => true); run = await skipSchool(command(run), () => true)
  run = (await beginInteraction(command(run), 'talk_parent', () => true)).run
  const preview = await previewInteraction(command(run), run.pendingInteractionId!, () => true)
  run = (await confirmInteraction(command(preview.run), run.pendingInteractionId!, (preview.result as { candidateId: string }).candidateId, () => true)).run
  return captureSave(run.runId)
}
beforeEach(async () => { await closeGameDB(); await deleteDB('cherished-game') })
it('read complete ID directly, preserve provenance and long-message pagination without fabricated dialogue', async () => {
  const data = await ready(), record = data.history.find(r => r.kind === 'interaction')!
  if (record.kind !== 'interaction') throw new Error('fixture')
  record.messages[0]!.text = '长原文"\n'.repeat(5000)
  const parts: string[] = []; let cursor: string | undefined
  do {
    const result = executeQuery(data, 'read_history', { recordId: record.recordId, limit: 1, ...(cursor ? { cursor } : {}) }) as any
    expect(result.ok).toBe(true); expect(JSON.stringify(result).length).toBeLessThanOrEqual(16000)
    const part = result.messages[0]; expect(part.messageId).toBe(record.messages[0]!.id)
    parts.push(part.text); cursor = part.complete ? undefined : result.nextCursor
  } while (cursor)
  expect(parts.join('')).toBe(record.messages[0]!.text)
  const origin = data.history.find(r => r.kind === 'origin')!
  const result = executeQuery(data, 'read_history', { recordId: origin.recordId }) as any
  expect(result.kind).toBe('source-text'); expect(result.messages[0].messageId).toBeNull(); expect(result.messages[0].text).toBe(origin.text)
  expect(executeQuery(data, 'read_history', { recordId: record.recordId.slice(0, 8) })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
  expect(executeQuery(data, 'read_history', { recordId: crypto.randomUUID() })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
})
it('literal search pages committed records only and does not mutate the snapshot', async () => {
  const data = await ready(), before = structuredClone(data)
  const found = executeQuery(data, 'search_history', { query: '梅芙', limit: 1 }) as any
  expect(found.ok).toBe(true); expect(found.results).toHaveLength(1); expect(found.nextCursor).toBeTruthy()
  expect(executeQuery(data, 'search_history', { query: '.*' })).toMatchObject({ ok: true, results: [] })
  expect(executeQuery(data, 'search_history', { query: '梅芙', limit: 11 })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  expect(executeQuery(data, 'search_history', { query: '不同', cursor: found.nextCursor })).toMatchObject({ ok: false })
  expect(data).toEqual(before)
})
it('query roots, runtime mapping, bounded children/string pages and stale cursors', async () => {
  const data = await ready()
  expect(executeQuery(data, 'query_data', { path: '' })).toMatchObject({ ok: true, readOnly: true, children: [{ path: '/state' }, { path: '/runtime' }] })
  expect(executeQuery(data, 'query_data', { path: '/runtime/npc/jocelyn/love' })).toMatchObject({ ok: true, source: 'derived', value: data.run.relationships.jocelyn.affection })
  const root = executeQuery(data, 'query_data', { path: '/state', limit: 1 }) as any
  expect(root.children).toHaveLength(1); expect(root.nextCursor).toBeTruthy()
  data.run.revision++
  expect(executeQuery(data, 'query_data', { path: '/state', cursor: root.nextCursor })).toMatchObject({ ok: false, error: { code: 'STALE_CURSOR' } })
  data.run.daughter.personality = '"\n'.repeat(12000)
  let cursor: string | undefined; const chunks: string[] = []
  do {
    const result = executeQuery(data, 'query_data', { path: '/state/daughter/personality', ...(cursor ? { cursor } : {}) }) as any
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(16000); chunks.push(result.value); cursor = result.nextCursor ?? undefined
  } while (cursor)
  expect(chunks.join('')).toBe(data.run.daughter.personality)
})
it('namespace/argument/prototype isolation, JSON Pointer decoded once, no implicit writes', async () => {
  const data = await ready()
  for (const path of ['/settings', '/proposal', '/preview', '/content', '/runs/other']) expect(executeQuery(data, 'query_data', { path })).toMatchObject({ ok: false, error: { code: 'PERMISSION_DENIED' } })
  for (const path of ['/state/__proto__', '/state/constructor', '/runtime/prototype', '/state/~2', 'state', '#/state']) expect(executeQuery(data, 'query_data', { path })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  expect(parsePointer('/state/~01')).toEqual(['state', '~1'])
  expect(executeQuery(data, 'query_data', { path: '/state', runId: 'other' })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  expect(executeQuery(data, 'query_data', { path: '/state', cursor: '' })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  expect(executeQuery(data, 'query_data', { path: '/state', cursor: JSON.stringify({ run: data.run.runId, revision: data.run.revision, kind: 'query_data', key: '/state', section: 'knowledge', index: 0, offset: 0 }) })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  expect(executeQuery(data, 'query_data', { path: '/state/chains' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
  expect(executeQuery(data, 'write_state', {})).toMatchObject({ ok: false, error: { code: 'UNKNOWN_TOOL', retryableByModel: true } })
})
it('default and maximum pages, large child descriptors, cross-run IDs and expired history cursors', async () => {
  const data = await ready(), record = data.history.find(r => r.kind === 'interaction')!
  if (record.kind !== 'interaction') throw new Error('fixture')
  record.messages = Array.from({ length: 21 }, (_, i) => ({ ...record.messages[0]!, id: crypto.randomUUID(), text: `原文 ${i}` }))
  const first = executeQuery(data, 'read_history', { recordId: record.recordId }) as any
  expect(first.messages).toHaveLength(20)
  expect(executeQuery(data, 'read_history', { recordId: record.recordId, cursor: first.nextCursor })).toMatchObject({ messages: [{ text: '原文 20' }], nextCursor: null })
  expect(executeQuery(data, 'read_history', { recordId: record.recordId, limit: 21 })).toMatchObject({ ok: false })
  const foreign = { ...record, runId: crypto.randomUUID(), recordId: crypto.randomUUID() }; data.history.push(foreign)
  expect(executeQuery(data, 'read_history', { recordId: foreign.recordId })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
  data.history.pop()
  data.run.revision++
  expect(executeQuery(data, 'read_history', { recordId: record.recordId, cursor: first.nextCursor })).toMatchObject({ ok: false, error: { code: 'STALE_CURSOR' } })
  data.run.daughter.parentBondSourceIds = Array.from({ length: 51 }, () => record.recordId)
  for (const [limit, count] of [[undefined, 20], [50, 50]] as const) {
    const result = executeQuery(data, 'query_data', { path: '/state/daughter/parentBondSourceIds', ...(limit ? { limit } : {}) }) as any
    expect(result.children).toHaveLength(count); expect(result.nextCursor).toBeTruthy(); expect(JSON.stringify(result).length).toBeLessThanOrEqual(16000)
  }
  expect(executeQuery(data, 'query_data', { path: '/state', limit: 51 })).toMatchObject({ ok: false })
  const daughter = executeQuery(data, 'query_data', { path: '/state/daughter' }) as any
  expect(daughter.children.find((c: any) => c.key === 'parentBondSourceIds')).toMatchObject({ expandable: true, path: '/state/daughter/parentBondSourceIds' })
  expect(executeQuery(data, 'query_data', { path: '/runtime/daughter/attachment' })).toMatchObject({ knowledge: { grantsKnowledge: false, basis: [{ sourceIdsPath: '/state/daughter/parentBondSourceIds' }] } })
  data.history = Array.from({ length: 11 }, () => ({ ...record, recordId: crypto.randomUUID(), text: '检索目标' }))
  expect((executeQuery(data, 'search_history', { query: '检索目标' }) as any).results).toHaveLength(5)
  expect((executeQuery(data, 'search_history', { query: '检索目标', limit: 10 }) as any).results).toHaveLength(10)
})
it('knowledge pages preserve distinct facts, message references and later disclosures even for a single oversized fact', async () => {
  const data = await ready(), record = data.history.find(r => r.kind === 'interaction')!
  if (record.kind !== 'interaction') throw new Error('fixture')
  const disclosure = { ...record, recordId: crypto.randomUUID() }; data.history.push(disclosure)
  const first = data.facts[0]!
  first.text = '只有女儿知道的小事'; first.knownBy = ['daughter']; first.sourceMessageIds = Array.from({ length: 1000 }, () => record.messages[0]!.id)
  const second = { ...first, id: crypto.randomUUID(), text: '后来告诉家长的约定', knownBy: ['daughter', 'parent'] as const, sourceMessageIds: [record.messages[1]!.id], disclosures: [{ characterId: 'parent' as const, sourceRecordId: disclosure.recordId, sourceMessageIds: [disclosure.messages[1]!.id], method: '亲口告知' }] }
  data.facts.push({ ...second, knownBy: [...second.knownBy] })
  const fragments = new Map<string, string>(); let cursor: string | undefined, pages = 0
  do {
    const result = executeQuery(data, 'read_history', { recordId: record.recordId, ...(cursor ? { cursor } : {}) }) as any
    expect(result.ok).toBe(true); expect(JSON.stringify(result).length).toBeLessThanOrEqual(16000)
    for (const fragment of result.knowledge.factFragments) {
      expect(fragment.encoding).toBe('json'); expect(fragment.offset).toBe((fragments.get(fragment.factId) ?? '').length)
      fragments.set(fragment.factId, (fragments.get(fragment.factId) ?? '') + fragment.text)
    }
    cursor = result.nextCursor ?? undefined
    expect(result.knowledgeComplete).toBe(!cursor); pages++
  } while (cursor)
  expect(pages).toBeGreaterThan(2)
  expect(JSON.parse(fragments.get(first.id)!)).toEqual(first)
  expect(JSON.parse(fragments.get(second.id)!)).toEqual(second)
})
it('page budget includes the actual next section and multi-digit message index', async () => {
  const data = await ready(), record = data.history.find(r => r.kind === 'interaction')!
  if (record.kind !== 'interaction') throw new Error('fixture')
  const sample = { ...record.messages[0]!, role: 'assistant' as const, speakerId: 'narrator' as const, speakerName: 'narrator' }
  record.participantIds = ['parent', 'daughter']; data.run.revision = 1
  for (let size = 6780; size <= 6900; size++) {
    record.messages = [8000, size, 1].map(length => ({ ...sample, id: crypto.randomUUID(), text: 'a'.repeat(length) }))
    const result = executeQuery(data, 'read_history', { recordId: record.recordId })
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(16000)
  }
  record.messages = Array.from({ length: 11 }, () => ({ ...sample, id: crypto.randomUUID(), text: 'a'.repeat(100) }))
  const first = executeQuery(data, 'read_history', { recordId: record.recordId, limit: 10 }) as any
  expect(JSON.parse(first.nextCursor).index).toBe(10)
  expect(executeQuery(data, 'read_history', { recordId: record.recordId, cursor: first.nextCursor })).toMatchObject({ messages: [{ messageId: record.messages[10]!.id }] })
})
