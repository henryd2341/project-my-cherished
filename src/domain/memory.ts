import { summaryDestinations } from './events'
import type { ModelRefs } from './modelRefs'
import { z } from 'zod'
import type { RunState, HistoryRecord } from './state'
import type { Fact } from './facts'
import type { InteractionDraft } from './interaction'

const ids = z.array(z.uuid()).max(50000).refine(values => new Set(values).size === values.length, '来源不能重复')
export const memorySchema = z.object({ ordinaryFactIds: ids }).strict()
export const chatCompressionSchema = z.object({ contentRevision: z.number().int().positive(), messageIds: ids.min(2), text: z.string().trim().min(1).max(8000) }).strict()
export type ChatCompression = z.infer<typeof chatCompressionSchema>
export const memoryProposalSchema = z.object({
  ordinaryFacts: z.array(z.object({ factId: z.uuid(), reason: z.string().trim().min(1).max(500) }).strict()).max(1000),
  chatSummary: z.string().trim().min(1).max(8000).nullable(),
}).strict()
export type MemoryProposal = z.infer<typeof memoryProposalSchema>

export function activeFacts(facts: Fact[]) {
  const replaced = new Set(facts.flatMap(fact => fact.supersedesFactId ? [fact.supersedesFactId] : []))
  return facts.filter(fact => !replaced.has(fact.id))
}
function protectedRecords(run: RunState, history: HistoryRecord[]) {
  const protectedIds = new Set([
    ...run.daughter.personalitySourceIds, ...run.daughter.parentBondSourceIds.slice(-1),
    ...Object.values(run.relationships).flatMap(relation => relation.sourceIds.slice(-1)),
    ...Object.values(run.chains).flatMap(chain => chain.submitted.map(row => row.recordId)),
  ])
  const records = new Map(history.map(row => [row.recordId, row]))
  for (const [target, relation] of Object.entries({ ...run.relationships, parent: { notes: run.daughter.parentBondNotes, sourceIds: run.daughter.parentBondSourceIds } })) {
    if (!relation.notes) continue
    for (const id of [...relation.sourceIds].reverse()) {
      const row = records.get(id)
      if (row?.kind !== 'interaction') continue
      const change = row.settlement.change
      const written = change.target === 'ai' ? change.relationshipNotes.find(note => note.target === target)?.text : row.summary
      if (written === relation.notes) { protectedIds.add(id); break }
    }
  }
  return protectedIds
}
export function validateMemory(run: RunState, facts: Fact[], memory = run.memory) {
  if (!memory) return
  for (const id of memorySchema.parse(memory).ordinaryFactIds) {
    const fact = facts.find(fact => fact.id === id)
    if (!fact || fact.runId !== run.runId || fact.kind !== 'experience' || fact.subjectIds.some(id => !fact.knownBy.includes(id))) throw new Error('不能移出约定、有效信息差、关系或性格事实；普通细节须有当前进度来源。')
  }
}
export function validateCompression(draft: InteractionDraft) {
  const cache = draft.compression
  if (!cache) return
  if (draft.mode !== 'ai' || cache.contentRevision > draft.contentRevision || draft.messages[cache.messageIds.length - 1]?.role !== 'assistant' || cache.messageIds.length > draft.messages.length - 2 || cache.messageIds.some((id, index) => id !== draft.messages[index]?.id)) throw new Error('压缩摘要覆盖的消息或版本已失效。')
}
export function compressionMessages(draft: InteractionDraft | null) {
  if (!draft || draft.mode !== 'ai' || draft.stage !== 'dialogue') return []
  // Keep the latest complete pair (or pending turn) verbatim for the next reply.
  const end = draft.messages.length - (draft.messages.at(-1)?.role === 'user' ? 3 : 2)
  return end >= 2 ? draft.messages.slice(0, end) : []
}

export function memoryProjection(run: RunState, history: HistoryRecord[], facts: Fact[], task?: { participants: string[]; location: string; text: string }, refs?: ModelRefs) {
  validateMemory(run, facts)
  const recordNo = (id: string) => refs ? refs.number('record', id) : id
  const messageNo = (id: string) => refs ? refs.number('message', id) : id
  const json = (value: unknown) => JSON.stringify(refs ? refs.convert(value) : value)
  const ordinary = new Set(run.memory?.ordinaryFactIds ?? []), protectedIds = protectedRecords(run, history)
  const current = activeFacts(facts), core = new Map<string, string>()
  const key: string[] = [], familyTalk: string[] = [], bond = { jocelyn: [] as string[], hudson: [] as string[], berenice: [] as string[] }
  const coreFacts: string[] = [], represented = new Set<string>()
  // IndexedDB returns snapshots in UUID order, not in story order.
  for (const record of [...history].sort((a, b) => a.monthIndex - b.monthIndex || (a.revision ?? 0) - (b.revision ?? 0) || a.recordId.localeCompare(b.recordId))) {
    const retained = current.filter(fact => fact.sourceRecordId === record.recordId && !ordinary.has(fact.id))
    const basis = protectedIds.has(record.recordId)
    const knownBy = [...new Set(retained.flatMap(fact => fact.knownBy))].join(',')
    const header = `[recordId=${recordNo(record.recordId)}; month=${record.monthIndex + 1}; participants=${record.participantIds.join(',')}${knownBy ? '; knownBy=' + knownBy : ''}]`
    if (record.kind === 'interaction') {
      const change = record.settlement.change
      const choice = change.target === 'ai' ? change : undefined
      for (const target of summaryDestinations(record.activityId, choice?.includeInKey === true, choice?.includeInFamilyTalk)) {
        const entries = target === 'key' ? key : target === 'familyTalk' ? familyTalk : bond[target]
        entries.push(`${header} ${record.summary}`)
        represented.add(record.recordId)
      }
    }
    if (!retained.length && !basis) continue
    const details = retained.map(fact => json({ factId: fact.id, text: fact.text, kind: fact.kind, sourceMessageIds: fact.sourceMessageIds, knownBy: fact.knownBy, disclosures: fact.disclosures }))
    if (basis) {
      if (record.kind === 'interaction') {
        const change = record.settlement.change
        if (change.target === 'ai') {
          const values = change.values.filter(row => row.group === 'relationships')
          if (values.length || change.relationshipNotes.length || change.personality) details.push(`已确认关系／性格依据：${json({ values, relationshipNotes: change.relationshipNotes, personality: change.personality })}`)
        } else if (['parent', 'jocelyn', 'hudson', 'berenice'].includes(change.target) || change.target === 'event') {
          if (record.summary === run.daughter.parentBondNotes || Object.values(run.relationships).some(relation => relation.notes === record.summary)) details.push(`当前关系说明：${record.summary}`)
          details.push(`已确认关系依据：${JSON.stringify(change.target === 'event' ? change.relationships : change)}`)
        }
      } else details.push(record.text)
    }
    if (record.kind === 'interaction') {
      const change = record.settlement.change
      // Fixed family chat creates a copy of its summary as its first fact; keep independent evidence, not that copy.
      const evidence = change.target === 'ai' ? details : change.target === 'parent'
        ? details.filter((_, i) => !retained[i] || retained[i]!.id !== record.settlement.facts[0]?.id)
        : []
      if (evidence.length) {
        coreFacts.push(`${header} ${evidence.join('\n')}`)
        represented.add(record.recordId)
      }
    }
    if (basis) {
      const node = Object.values(run.chains).flatMap(chain => chain.submitted).find(row => row.recordId === record.recordId)
      if (node) details.push(`已确认节点结果：${JSON.stringify(node.outcome)}`)
    }
    const entry = `${header} ${details.join('\n')}`
    core.set(record.recordId, entry)
  }
  const marginal = history.filter((record): record is Extract<HistoryRecord, { kind: 'interaction' }> => record.kind === 'interaction' && !represented.has(record.recordId))
    .map(record => ({ record, score: (task?.participants.some(id => id !== 'daughter' && record.participantIds.includes(id)) ? 8 : 0) + (task?.location === record.locationId ? 4 : 0) + (current.some(fact => fact.sourceRecordId === record.recordId && fact.kind === 'promise') ? 8 : 0) + (task?.text && record.messages.some(message => task.text.split(/\s+/).some(word => word.length >= 2 && message.text.includes(word))) ? 4 : 0) + record.monthIndex }))
    .sort((a, b) => b.score - a.score || (b.record.revision ?? 0) - (a.record.revision ?? 0)).slice(0, 8)
    .map(({ record }) => `[recordId=${recordNo(record.recordId)}; messages=${record.messages.map(message => messageNo(message.id)).join(',')}; knownBy=${[...new Set(facts.filter(fact => fact.sourceRecordId === record.recordId).flatMap(fact => fact.knownBy))].join(',')}] ${record.summary}`)
  return { core, marginal, coreFacts, eventSummary: { key, familyTalk, bond } }
}
