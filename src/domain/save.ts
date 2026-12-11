import { z } from 'zod'
import { runSchema, garmentSchema, acceptedDesignSchema, type Asset, type HistoryRecord } from './state'
import { activityIdSchema, characterIdSchema, draftSchema, factSchema, messageSchema, previewSchema, toolTraceSchema } from './interaction'
import { AppError } from './errors'
import { validateGarment } from './garment'
import { garmentPresets } from '../content/wardrobe/presets'
import { eventChainId, eventNodeSchema, summarySelectionError } from './events'
import { modelRefs } from './modelRefs'
import { validateCompression, validateMemory } from './memory'

export const saveLimits = { bytes: 100 * 1024 * 1024, messageBytes: 64 * 1024, messages: 50_000, array: 50_000, depth: 40 }
export const invalidSave = (message: string): never => { throw new AppError('INVALID_IMPORT', message) }
const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const base = z.object({ runId: z.uuid(), recordId: z.uuid(), monthIndex: z.number().int().min(0).max(5), revision: integer.optional(), participantIds: z.array(characterIdSchema).min(1), title: z.string().min(1), text: z.string() }).strict()
const historySchema = z.discriminatedUnion('kind', [
  base.extend({ kind: z.enum(['origin', 'course', 'skipped_school', 'month_end', 'daily']) }),
  base.extend({ kind: z.literal('interaction'), activityId: activityIdSchema, playerRole: z.enum(['parent', 'daughter']), locationId: z.enum(['home', 'academy', 'market', 'windmill_square', 'riverbank']), messages: z.array(messageSchema).min(1), settlement: previewSchema, summary: z.string().min(1), factIds: z.array(z.uuid()), settlementTrace: toolTraceSchema.optional() }),
])
const resultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily'), recordId: z.uuid(), feedback: z.string() }).strict(),
  z.object({ kind: z.literal('interaction'), interactionId: z.uuid() }).strict(),
  z.object({ kind: z.literal('preview'), interactionId: z.uuid(), candidateId: z.uuid() }).strict(),
  z.object({ kind: z.literal('record'), recordId: z.uuid() }).strict(),
  z.object({ kind: z.literal('abandoned'), interactionId: z.uuid() }).strict(),
])
export const receiptSchema = z.object({ runId: z.uuid(), commandId: z.uuid(), revision: integer, result: resultSchema.nullable().optional() }).strict()
const dataSchema = z.object({
  run: runSchema, draft: draftSchema.nullable(), history: z.array(historySchema), facts: z.array(factSchema),
  designs: z.array(acceptedDesignSchema), garments: z.array(garmentSchema).min(1), commandReceipts: z.array(receiptSchema),
}).strict()
export type SaveSnapshot = Omit<z.infer<typeof dataSchema>, 'history'> & { assets: Asset[]; history: HistoryRecord[] }
export type Checkpoint = { id: string; runId: string; name: string; createdAt: number; generation: number; revoked: boolean; snapshot: SaveSnapshot }
export const portableSchema = dataSchema.extend({
  format: z.literal('my-cherished-save'), schemaVersion: z.literal(1), rulesetId: z.literal('demo-v1'), contentVersion: z.literal(1), exportedAt: integer,
  assets: z.array(z.object({ runId: z.uuid(), assetId: z.uuid(), mime: z.enum(['image/png', 'image/jpeg', 'image/webp']), base64: z.string().min(4) }).strict()),
})
export type PortableSave = z.infer<typeof portableSchema>

export function checkStructure(value: unknown, depth = 0) {
  if (depth > saveLimits.depth) invalidSave('存档嵌套超过 40 层。')
  if (!value || typeof value !== 'object') return
  const values = Object.values(value)
  if (values.length > (Array.isArray(value) ? saveLimits.array : 1000)) invalidSave('存档数组或对象超过结构预算。')
  for (const child of values) checkStructure(child, depth + 1)
}
const unique = (ids: string[], label: string) => { if (new Set(ids).size !== ids.length) invalidSave(`${label}标识重复。`) }
export function validateSnapshot(input: SaveSnapshot): SaveSnapshot {
  const { assets, ...rest } = input
  if (assets.length > saveLimits.array) invalidSave('资源数组超过 50,000 项预算。')
  checkStructure(rest)
  const snapshot = { ...dataSchema.parse(rest), assets }
  const { run, draft, history, facts, garments, commandReceipts } = snapshot
  validateMemory(run, facts)
  if (draft) validateCompression(draft)
  unique(history.map(r => r.recordId), '经历'); unique(facts.map(r => r.id), '事实'); unique(garments.map(r => r.garmentId), '成衣'); unique(assets.map(r => r.assetId), '资源'); unique(commandReceipts.map(r => r.commandId), '命令'); unique(run.ownedGarments, '已拥有成衣')
  if ([...history, ...facts, ...garments, ...assets, ...commandReceipts, ...(draft ? [draft] : [])].some(r => r.runId !== run.runId)) invalidSave('存档混入其他进度。')
  const records = new Map(history.map(r => [r.recordId, r])), factMap = new Map(facts.map(r => [r.id, r]))
  const recordMessages = new Map(history.filter(r => r.kind === 'interaction').map(r => [r.recordId, new Set(r.messages.map(m => m.id))]))
  const sources = (ids: string[]) => { unique(ids, '来源'); if (ids.some(id => !records.has(id))) invalidSave('经历来源缺失。') }
  sources(run.daughter.personalitySourceIds); sources(run.daughter.parentBondSourceIds)
  for (const relation of Object.values(run.relationships)) sources(relation.sourceIds)
  if (history.some(r => r.monthIndex > run.monthIndex || (r.revision ?? 0) > run.revision) || commandReceipts.some(r => r.revision > run.revision)) invalidSave('记录来自进度之后。')
  const messages = history.flatMap(r => r.kind === 'interaction' ? r.messages : [])
  if (messages.length > saveLimits.messages) invalidSave('正式消息超过 50,000 条；没有截断数据。')
  unique([...messages, ...(draft?.messages ?? [])].map(m => m.id), '消息')
  const refs = modelRefs(history, draft)
  if (run.lastMessageNo === undefined && [...messages, ...(draft?.messages ?? [])].some(m => m.modelNo !== undefined)) invalidSave('消息短号缺少进度序号。')
  if (run.lastMessageNo !== undefined && (refs.lastMessageNo > run.lastMessageNo || draft?.messages.some(m => m.modelNo === undefined))) invalidSave('消息短号超出进度序号。')
  if ([...messages, ...(draft?.messages ?? [])].some(m => new TextEncoder().encode(m.text).length > saveLimits.messageBytes)) invalidSave('单条消息超过 64 KiB。')
  const checkSource = (recordId: string, ids: string[], people: string[]) => {
    const source = records.get(recordId)
    unique(ids, '事实消息来源')
    if (source?.kind !== 'interaction' || ids.some(id => !recordMessages.get(recordId)?.has(id)) || people.some(id => !source.participantIds.some(p => p === id))) invalidSave('事实来源或知情人不匹配。')
  }
  for (const fact of facts) {
    const record = records.get(fact.sourceRecordId)
    checkSource(fact.sourceRecordId, fact.sourceMessageIds, record?.kind === 'interaction' && record.settlement.change.target === 'ai' && record.playerRole === 'daughter' ? fact.subjectIds.filter(id => id !== 'parent') : fact.subjectIds)
    if (fact.supersedesFactId) {
      const old = factMap.get(fact.supersedesFactId), previous = old && records.get(old.sourceRecordId)
      if (!old || !previous || !record || old.id === fact.id || (previous.revision ?? 0) >= (record.revision ?? 0)) invalidSave('更新事实的前序来源不合法。')
    }
    const learned = fact.disclosures.map(d => d.characterId)
    checkSource(fact.sourceRecordId, fact.sourceMessageIds, fact.knownBy.filter(id => !learned.includes(id)))
    for (const disclosure of fact.disclosures) checkSource(disclosure.sourceRecordId, disclosure.sourceMessageIds, [disclosure.characterId])
    const source = records.get(fact.sourceRecordId)
    if (source?.kind !== 'interaction' || !source.factIds.includes(fact.id)) invalidSave('事实没有对应经历索引。')
  }
  for (const row of history) if (row.kind === 'interaction') {
    if (row.settlement.recordId !== row.recordId || row.summary !== row.settlement.summary || row.text !== row.messages.map(m => `${m.speakerName}：${m.text}`).join('\n') || JSON.stringify(row.factIds) !== JSON.stringify(row.settlement.facts.map(f => f.id))) invalidSave('经历摘要或原文关联不一致。')
    for (const fact of row.settlement.facts) if (JSON.stringify(factMap.get(fact.id)) !== JSON.stringify(fact)) invalidSave('经历事实快照不一致。')
    const change = row.settlement.change, outcome = change.target === 'event' ? change.outcome : change.target === 'ai' ? change.eventOutcome?.outcome : undefined
    if (eventNodeSchema.safeParse(row.activityId).success !== !!outcome) invalidSave('事件经历缺少节点结果，或普通活动包含节点结果。')
    if (change.target === 'ai') {
      const error = summarySelectionError(row.activityId, change)
      if (error) invalidSave(error)
    }
    if (outcome) {
      const node = run.chains[eventChainId(outcome.nodeId)].submitted.find(n => n.recordId === row.recordId)
      if (!node || node.nodeId !== row.activityId || JSON.stringify(node.outcome) !== JSON.stringify(outcome)) invalidSave('事件经历与节点不一致。')
      if (change.target === 'ai') checkSource(row.recordId, change.eventOutcome!.sourceMessageIds, row.participantIds)
    }
  }
  for (const [chainId, chain] of Object.entries(run.chains)) for (const node of chain.submitted) {
    const record = records.get(node.recordId)
    if (record?.kind !== 'interaction' || record.activityId !== node.nodeId || record.monthIndex !== node.monthIndex || eventChainId(node.nodeId) !== chainId) invalidSave('事件节点缺少对应经历。')
  }
  for (const receipt of commandReceipts) if (receipt.result && 'recordId' in receipt.result && !records.has(receipt.result.recordId)) invalidSave('命令回执经历缺失。')
  if ((draft?.id ?? null) !== run.pendingInteractionId || (draft && (draft.reservation.actionPoints > run.actionPoints || draft.reservation.money > run.money))) invalidSave('未结算互动或预占资源不一致。')
  if (garments.length !== run.ownedGarments.length || garments.some(g => !run.ownedGarments.includes(g.garmentId))) invalidSave('已拥有成衣资源不完整。')
  const designs = new Map<string, typeof snapshot.designs[number]['design']>()
  for (const row of snapshot.designs) {
    const design = validateGarment(row.design), key = design.id + ':' + design.revision
    if (row.runId !== run.runId || designs.has(key)) invalidSave('定制设计版本重复或属于其他进度。')
    designs.set(key, design)
  }
  for (const design of designs.values()) if (design.revision > 1 && !designs.has(design.id + ':' + (design.revision - 1))) invalidSave('定制设计缺少前一版本。')
  const bought = new Set<string>()
  for (const garment of garments) {
    const source = garment.source
    if (source.kind === 'preset') {
      const preset = garmentPresets.find(p => p.design.id === source.templateId)
      if (!preset || garment.design.id !== preset.design.id) invalidSave('预制衣物来源不匹配。')
    } else {
      const key = source.designId + ':' + source.revision
      if (bought.has(key) || JSON.stringify(designs.get(key)) !== JSON.stringify(garment.design)) invalidSave('定制成衣与已接受版本不匹配或被重复购入。')
      bought.add(key)
    }
    validateGarment(garment.design)
  }
  if (run.profile.avatarAssetId !== 'default-parent' && !assets.some(a => a.assetId === run.profile.avatarAssetId)) invalidSave('头像资源缺失，不接受外链头像。')
  return snapshot
}
