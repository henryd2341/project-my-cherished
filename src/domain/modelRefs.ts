import { z } from 'zod'
import type { HistoryRecord } from './state'
import type { CompleteMessage, InteractionDraft, SettlementPreview } from './interaction'
import type { Fact } from './facts'

export const shortId = z.number().int().positive().safe()
type Kind = 'record' | 'message' | 'fact'
const fields: Readonly<Record<string, Kind>> = {
  recordId: 'record', sourceRecordId: 'record', sourceIds: 'record', personalitySourceIds: 'record', parentBondSourceIds: 'record',
  messageId: 'message', sourceMessageIds: 'message', factId: 'fact', supersedesFactId: 'fact',
}
export class RefError extends Error {}

// Committed history is append-only. Only draft messages need a persisted high-water mark after revocation.
export function modelRefs(history: HistoryRecord[], draft?: Pick<InteractionDraft, 'messages'> | null) {
  const ids = { record: new Map<string, number>(), message: new Map<string, number>(), fact: new Map<string, number>() }
  const reverse = { record: new Map<number, string>(), message: new Map<number, string>(), fact: new Map<number, string>() }
  function add(kind: Kind, uuid: string, n: number) {
    if (reverse[kind].has(n) || ids[kind].has(uuid)) throw new RefError('进度内的模型引用重复。')
    ids[kind].set(uuid, n); reverse[kind].set(n, uuid)
  }
  const ordered = [...history].sort((a,b) => (a.revision ?? 0) - (b.revision ?? 0) || a.recordId.localeCompare(b.recordId))
  const messages: CompleteMessage[] = []
  for (const row of ordered) {
    add('record', row.recordId, ids.record.size + 1)
    if (row.kind === 'interaction') {
      for (const id of row.factIds) add('fact', id, ids.fact.size + 1)
      for (const m of row.messages) messages.push(m)
    }
  }
  for (const m of draft?.messages ?? []) messages.push(m)
  for (const m of messages) if (m.modelNo !== undefined) add('message', m.id, m.modelNo)
  let legacy = 0
  for (const m of messages) if (m.modelNo === undefined) {
    do { legacy++ } while (reverse.message.has(legacy))
    add('message', m.id, legacy)
  }
  let lastMessageNo = 0
  for (const n of reverse.message.keys()) lastMessageNo = Math.max(lastMessageNo, n)
  function number(kind: Kind, uuid: string) {
    const n = ids[kind].get(uuid)
    if (n === undefined) throw new RefError('来源不属于当前进度。')
    return n
  }
  function uuid(kind: Kind, n: unknown) {
    const id = typeof n === 'number' && reverse[kind].get(n)
    if (!id) throw new RefError('短号无效或已撤销，请使用当前进度提供的整数引用。')
    return id
  }
  function convert(value: unknown, decode = false, key = '', depth = 0): unknown {
    if (depth > 40) throw new RefError('参数嵌套过深。')
    if (Array.isArray(value)) return value.map(v => convert(v, decode, key, depth + 1))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, convert(v, decode, k, depth + 1)]))
    if (!Object.hasOwn(fields, key)) return value
    return decode ? uuid(fields[key]!, value) : number(fields[key]!, String(value))
  }
  function fact(f: Fact) {
    const { id, runId: _, ...body } = f
    return convert({ factId: id, ...body })
  }
  function preview(p: SettlementPreview) {
    // These records do not exist until confirmation; model-visible short numbers identify committed sources only.
    const { recordId: _, facts, ...body } = p
    return convert({ ...body, facts: facts.map(({ id, runId, sourceRecordId, disclosures, ...f }) => ({ ...f, disclosures: disclosures.map(({sourceRecordId, ...d}) => d) })) })
  }
  return { lastMessageNo, number, uuid, convert, fact, preview }
}
export type ModelRefs = ReturnType<typeof modelRefs>

export function modelSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(modelSchema)
  if (!value || typeof value !== 'object') return value
  if ('format' in value && value.format === 'uuid') return { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
  return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, modelSchema(v)]))
}
