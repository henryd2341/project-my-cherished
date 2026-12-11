import { modelSchema, type ModelRefs } from './modelRefs'
import { z } from 'zod'
import jsonPatch, { type Operation } from 'fast-json-patch'
import { abilities, specialties, npcNames, pressureFactor } from '../content/rules'
import { isWorkActivity, workActivities } from '../content/work'
import { factSchema, characterIdSchema, type Fact } from './facts'
import { parsePointer } from './pointer'
import type { InteractionDraft, SettlementPreview } from './interaction'
import type { RunState } from './state'
import { eventOutcomeSchema, advanceEventChain, eventChainId, summarySelectionError } from './events'

const keys = <T extends Record<string, unknown>>(value: T) => Object.keys(value) as [keyof T & string, ...(keyof T & string)[]]
const sources = z.array(z.uuid()).min(1).max(64).refine(ids => new Set(ids).size === ids.length, '来源不能重复')
const deltaSchema = z.object({ delta: z.number().int().safe(), sourceMessageIds: sources }).strict()
const jobPaySchema = z.object({ amount: z.number().int().safe(), sourceMessageIds: sources }).strict()
const eventProposalSchema = z.object({ outcome: eventOutcomeSchema, sourceMessageIds: sources }).strict()
const textUpdate = z.object({ text: z.string().trim().min(1).max(500), sourceMessageIds: sources }).strict()
const personalityUpdate = textUpdate.extend({ text: z.string().trim().min(1).max(2000) })
export const relationTargetSchema = z.enum(['parent', ...keys(npcNames)])
const stateKeys = ['stress', 'mood', 'rebelliousness', 'goodness'] as const
export const factProposalSchema = factSchema.omit({ id: true, runId: true, sourceRecordId: true }).extend({
  sourceMessageIds: sources,
  disclosures: z.array(z.object({ characterId: characterIdSchema, sourceMessageIds: sources, method: z.string().trim().min(1).max(500) }).strict()).max(5),
})
export const proposalSchema = z.object({
  deltas: z.object({
    abilities: z.partialRecord(z.enum(keys(abilities)), deltaSchema), specialities: z.partialRecord(z.enum(keys(specialties)), deltaSchema),
    state: z.partialRecord(z.enum(stateKeys), deltaSchema), relationships: z.partialRecord(relationTargetSchema, deltaSchema),
  }).strict(),
  facts: z.array(factProposalSchema).max(64), relationshipNotes: z.array(textUpdate.extend({ target: relationTargetSchema })).max(4),
  personalityUpdate: personalityUpdate.optional(), jobPay: jobPaySchema.optional(), eventOutcome: eventProposalSchema.optional(), includeInKey: z.boolean().optional(), includeInFamilyTalk: z.boolean().optional(), summary: z.string().trim().min(1).max(4000),
}).strict()
export type SettlementProposal = z.infer<typeof proposalSchema>
export const submitSchema = z.object({ patches: z.array(z.object({ op: z.enum(['add', 'replace', 'test']), path: z.string().max(2048), value: z.json() }).strict()).min(1).max(64) }).strict()
type Code = 'INVALID_PATCH' | 'PATCH_OP_FORBIDDEN' | 'PATCH_PATH_FORBIDDEN' | 'PATCH_TEST_FAILED' | 'INVALID_PROPOSAL'
export class ProposalError extends Error {
  constructor(readonly code: Code, message: string, readonly opIndex?: number, readonly path?: string) { super(message) }
  result() { return { ok: false as const, code: this.code, opIndex: this.opIndex, path: this.path, message: this.message, retryableByModel: true, hint: '重新提交完整 patches；每次从空提议开始，遗漏项目不继承。' } }
}
const reject = (code: Code, message: string, index?: number, path?: string): never => { throw new ProposalError(code, message, index, path) }
const empty = () => ({ deltas: { abilities: {}, specialities: {}, state: {}, relationships: {} }, facts: [], relationshipNotes: [], summary: '' })
const unique = (values: string[]) => new Set(values).size === values.length
const allowedRelation = (draft: InteractionDraft, target: string) => target === 'parent' || (draft.activityId !== 'talk_parent' && draft.participantIds.some(id => id === target))

export function proposalPaths(draft: InteractionDraft) {
  return [...Object.keys(abilities).map(k => `/deltas/abilities/${k}`), ...Object.keys(specialties).map(k => `/deltas/specialities/${k}`), ...stateKeys.map(k => `/deltas/state/${k}`), ...relationTargetSchema.options.filter(k => allowedRelation(draft, k)).map(k => `/deltas/relationships/${k}`), ...(isWorkActivity(draft.activityId) ? ['/jobPay'] : []), ...(draft.event ? ['/eventOutcome'] : ['/includeInKey']), ...(draft.activityId === 'talk_parent' ? ['/includeInFamilyTalk'] : []), '/facts/-', '/relationshipNotes/-', '/personalityUpdate', '/summary']
}
const fieldSchema = (schema: z.ZodType) => modelSchema(z.toJSONSchema(schema)) as ReturnType<typeof z.toJSONSchema>
export function draftTarget(draft: InteractionDraft, inputPath: string) {
  let path = inputPath.startsWith('/proposal/') ? inputPath.slice('/proposal'.length) : inputPath
  path = path.replace(/^\/state\/daughter\/abilities\//, '/deltas/abilities/').replace(/^\/state\/daughter\/specialties\//, '/deltas/specialities/')
    .replace(/^\/runtime\/daughter\/abilities\/([^/]+)\/value$/, '/deltas/abilities/$1').replace(/^\/runtime\/daughter\/specialities\/[^/]+\/items\/([^/]+)\/value$/, '/deltas/specialities/$1')
    .replace(/^\/(state|runtime)\/daughter\/(stress|mood|rebelliousness|goodness)(?:\/value)?$/, '/deltas/state/$2')
    .replace(/^\/state\/daughter\/parentBond$/, '/deltas/relationships/parent').replace(/^\/runtime\/daughter\/attachment\/value$/, '/deltas/relationships/parent')
    .replace(/^\/state\/relationships\/([^/]+)\/affection$/, '/deltas/relationships/$1').replace(/^\/runtime\/npc\/([^/]+)\/love$/, '/deltas/relationships/$1')
    .replace(/^\/(state|runtime)\/daughter\/personality$/, '/personalityUpdate')
  if (isWorkActivity(draft.activityId) && path === '/state/money') path = '/jobPay'
  if (!proposalPaths(draft).includes(path)) return undefined
  if (path === '/eventOutcome' && draft.event) return { path, allowedOps: ['add', 'test'], valueSchema: fieldSchema(z.object({ outcome: eventOutcomeSchema.options.find(s => s.shape.nodeId.value === draft.event!.nodeId)!, sourceMessageIds: sources }).strict()), limits: { required: true, source: '仅本次完整有效消息；参与、同意、边界和分别意愿必须明确，未说清请返聊，不默认同意。', progression: '应用校验当前节点、前情及跨月约束；不接受完成标志或下一节点。' } }
  if (path === '/includeInFamilyTalk') return { path, allowedOps: ['add', 'test'], valueSchema: fieldSchema(z.boolean()), limits: { source: 'true 将本次 summary 收录到亲子核心对话；false 或省略不收录。和 /includeInKey 最多选一项为 true。' } }
  if (path === '/includeInKey') return { path, allowedOps: ['add', 'test'], valueSchema: fieldSchema(z.boolean()), limits: { source: '由你判断本次总结是否值得长期列入女儿的重要经历。true 收录 summary；false 或省略不收录，原文和事实照常保存。' } }
  if (path === '/jobPay' && isWorkActivity(draft.activityId)) return { path, allowedOps: ['add', 'test'], valueSchema: fieldSchema(jobPaySchema), limits: { proposal: workActivities[draft.activityId].aiPay, pressureFactor: pressureFactor(draft.startContext.stress), required: true, stress: '工作结束固定 +5，覆盖压力提议；最后夹紧至100。' } }
  if (path === '/deltas/state/stress' && isWorkActivity(draft.activityId)) return { path, allowedOps: ['add', 'test'], valueSchema: fieldSchema(deltaSchema), limits: { fixedDelta: 5, final: [0, 100], replacesProposal: true } }
  const [, , group, key] = path.split('/')
  const numeric = path.startsWith('/deltas/'), limit = group === 'abilities' ? 2 : group === 'specialities' ? 5 : group === 'relationships' ? 20 : ['stress', 'mood'].includes(key!) ? 10 : 3
  const schema = numeric ? deltaSchema : path === '/facts/-' ? factProposalSchema : path === '/relationshipNotes/-' ? textUpdate.extend({ target: relationTargetSchema }) : path === '/personalityUpdate' ? personalityUpdate : proposalSchema.shape.summary
  return { path, allowedOps: path === '/summary' ? ['replace', 'test'] : ['add', 'test'], valueSchema: fieldSchema(schema), limits: numeric ? { proposal: [-limit, limit], final: group === 'state' ? [key === 'goodness' ? -100 : 0, 100] : [0, 1000], consideratePositiveFactor: group === 'relationships' ? 1.2 : 1, ...(key === 'parent' && draft.activityId !== 'talk_parent' ? { requires: '同来源的明确家庭关系事实，subjectIds 含 parent 与 daughter，kind 为 relationship。' } : {}) } : { source: '仅本次完整有效消息；知情限当前参与者，事实不能伪造记录 ID。', ...(path === '/personalityUpdate' ? { mode: 'text 是更新后的完整长期性格描述，保留基线，仅按来源作小幅渐变；不能把暂时心情变成人格。' } : {}) } }
}

export function validateProposal(input: unknown, draft: InteractionDraft, facts: Fact[]): SettlementProposal {
  const parsed = proposalSchema.safeParse(input)
  if (!parsed.success) return reject('INVALID_PROPOSAL', `提议字段或类型无效：${parsed.error.issues[0]?.path.join('.') ?? '根节点'}。`)
  if (!['talk_parent', 'talk_jocelyn', 'talk_hudson', 'talk_berenice', 'explore_river'].includes(draft.activityId) && !isWorkActivity(draft.activityId) && !draft.event) return reject('INVALID_PROPOSAL', '此活动尚未开放这个结算权限。')
  const proposal = parsed.data, messageIds = new Set(draft.messages.map(m => m.id))
  const checkSources = (ids: string[]) => { if (ids.some(id => !messageIds.has(id))) reject('INVALID_PROPOSAL', '来源必须属于本次完整有效对话。') }
  if (isWorkActivity(draft.activityId) !== !!proposal.jobPay) reject('INVALID_PROPOSAL', '工作必须提交有来源的 jobPay；其他活动不能发金币。')
  if (proposal.jobPay) checkSources(proposal.jobPay.sourceMessageIds)
  if (!!draft.event !== !!proposal.eventOutcome) reject('INVALID_PROPOSAL', '作者节点必须提交有来源的 eventOutcome；普通活动不能推进节点。未说清的参与或同意请返回对话澄清。')
  const selectionError = summarySelectionError(draft.activityId, proposal)
  if (selectionError) reject('INVALID_PROPOSAL', selectionError)
  if (proposal.eventOutcome) {
    if (proposal.eventOutcome.outcome.nodeId !== draft.event!.nodeId) reject('INVALID_PROPOSAL', '只能提交当前已开放节点。')
    checkSources(proposal.eventOutcome.sourceMessageIds)
  }
  for (const group of Object.values(proposal.deltas)) for (const row of Object.values(group)) checkSources(row.sourceMessageIds)
  for (const [target, delta] of Object.entries(proposal.deltas.relationships)) {
    if (!allowedRelation(draft, target)) reject('INVALID_PROPOSAL', '不能改变未参与人物的关系。')
    if (target === 'parent' && draft.activityId !== 'talk_parent' && !proposal.facts.some(f => f.kind === 'relationship' && f.subjectIds.includes('parent') && f.subjectIds.includes('daughter') && delta.sourceMessageIds.every(id => f.sourceMessageIds.includes(id)))) reject('INVALID_PROPOSAL', '外出聊天的亲子变化需要同来源的明确家庭关系事实。')
  }
  for (const fact of proposal.facts) {
    checkSources(fact.sourceMessageIds)
    const subjects = draft.activityId === 'talk_parent' ? draft.participantIds : [...draft.participantIds, 'parent']
    if (!unique(fact.subjectIds) || !unique(fact.knownBy) || fact.subjectIds.some(id => !subjects.includes(id)) || fact.knownBy.some(id => !draft.participantIds.includes(id))) reject('INVALID_PROPOSAL', '事实人物或知情范围越界。')
    if (fact.supersedesFactId && !facts.some(old => old.id === fact.supersedesFactId && old.runId === draft.runId)) reject('INVALID_PROPOSAL', '更新事实须引用当前进度已确认的事实。')
    if (!unique(fact.disclosures.map(d => d.characterId))) reject('INVALID_PROPOSAL', '告知记录重复。')
    for (const disclosure of fact.disclosures) {
      checkSources(disclosure.sourceMessageIds)
      if (!draft.participantIds.includes(disclosure.characterId) || !fact.knownBy.includes(disclosure.characterId)) reject('INVALID_PROPOSAL', '告知对象必须参与本次对话并列为知情人。')
    }
  }
  if (!unique(proposal.facts.flatMap(f => f.supersedesFactId ? [f.supersedesFactId] : []))) reject('INVALID_PROPOSAL', '同一事实不能被重复更新。')
  if (proposal.personalityUpdate) checkSources(proposal.personalityUpdate.sourceMessageIds)
  if (!unique(proposal.relationshipNotes.map(n => n.target))) reject('INVALID_PROPOSAL', '关系说明不能重复。')
  for (const note of proposal.relationshipNotes) {
    checkSources(note.sourceMessageIds)
    if (!allowedRelation(draft, note.target) || (note.target === 'parent' && draft.activityId !== 'talk_parent' && !proposal.facts.some(f => f.kind === 'relationship' && f.subjectIds.includes('parent') && f.subjectIds.includes('daughter') && note.sourceMessageIds.every(id => f.sourceMessageIds.includes(id))))) reject('INVALID_PROPOSAL', '关系说明超出活动或来源权限。')
  }
  return proposal
}
function ownValue(root: unknown, parts: string[]): { exists: boolean; value?: unknown } {
  let value = root
  for (const part of parts) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, part) || (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(part))) return { exists: false }
    value = (value as Record<string, unknown>)[part]
  }
  return { exists: true, value }
}
function checkJson(value: unknown, depth = 0) {
  if (depth > 40 || value === undefined || (typeof value === 'number' && !Number.isFinite(value)) || ['bigint', 'symbol', 'function'].includes(typeof value)) reject('INVALID_PATCH', '参数必须是有限、合法 JSON，嵌套不超过 40 层。')
  if (value && typeof value === 'object') {
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) reject('INVALID_PATCH', '参数必须是普通 JSON。')
    for (const [key, child] of Object.entries(value)) { if (['__proto__', 'prototype', 'constructor'].includes(key)) reject('PATCH_PATH_FORBIDDEN', '禁止原型字段。'); checkJson(child, depth + 1) }
  }
}
export function applyProposal(input: unknown, draft: InteractionDraft, facts: Fact[], refs?: ModelRefs): SettlementProposal {
  checkJson(input)
  if (new TextEncoder().encode(JSON.stringify(input)).length > 64 * 1024) return reject('INVALID_PATCH', '参数超过 64 KiB。')
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k !== 'patches') || !('patches' in input) || !Array.isArray(input.patches) || !input.patches.length || input.patches.length > 64) return reject('INVALID_PATCH', '参数须为仅含 patches 的对象，包含 1–64 个操作。')
  const working = empty()
  for (const [index, patch] of input.patches.entries()) {
    let raw = patch
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !['op', 'path', 'value'].includes(k)) || !Object.hasOwn(raw, 'value') || typeof raw.path !== 'string' || raw.path.length > 2048) reject('INVALID_PATCH', '操作只接受 op、path、value。', index)
    if (!['add', 'replace', 'test'].includes(raw.op)) reject('PATCH_OP_FORBIDDEN', '仅开放 add、replace、test。', index)
    let parts: string[]
    try { parts = parsePointer(raw.path) } catch { return reject('PATCH_PATH_FORBIDDEN', '非法或原型路径。', index) }
    if (!parts.length || parts.some(p => !p)) reject('PATCH_PATH_FORBIDDEN', '不允许根路径或空路径段。', index)
    if (refs) raw = { ...raw, value: refs.convert(raw.value, true, parts.filter(part => part !== '-' && !/^\d+$/.test(part)).at(-1)) }
    const current = ownValue(working, parts)
    if (raw.op === 'test') { if (!current.exists) reject('PATCH_PATH_FORBIDDEN', 'test 只能检查提议中已有字段。', index, raw.path) }
    else if (raw.op === 'add') {
      const [root, group, key] = parts
      const numeric = root === 'deltas' && parts.length === 3 && ((group === 'abilities' && Object.hasOwn(abilities, key!)) || (group === 'specialities' && Object.hasOwn(specialties, key!)) || (group === 'state' && stateKeys.some(k => k === key)) || (group === 'relationships' && relationTargetSchema.safeParse(key).success && allowedRelation(draft, key!)))
      const append = parts.length === 2 && ['facts', 'relationshipNotes'].includes(root!) && group === '-'
      if ((!numeric && !append && !(parts.length === 1 && (root === 'personalityUpdate' || (root === 'includeInKey' && !draft.event) || (root === 'includeInFamilyTalk' && draft.activityId === 'talk_parent') || (root === 'jobPay' && isWorkActivity(draft.activityId)) || (root === 'eventOutcome' && draft.event)))) || current.exists) reject('PATCH_PATH_FORBIDDEN', 'add 只能创建授权叶项或追加 /-，不能覆盖已有值。', index, raw.path)
      const valueSchema = numeric ? deltaSchema : (root === 'includeInKey' || root === 'includeInFamilyTalk') ? z.boolean() : root === 'facts' ? factProposalSchema : root === 'relationshipNotes' ? textUpdate.extend({ target: relationTargetSchema }) : root === 'jobPay' ? jobPaySchema : root === 'eventOutcome' ? eventProposalSchema : personalityUpdate
      if (!valueSchema.safeParse(raw.value).success) reject('INVALID_PROPOSAL', '新增项的字段或类型无效。', index, raw.path)
    } else {
      const editable = raw.path === '/summary' || /^\/(?:facts|relationshipNotes)\/(?:0|[1-9]\d*)\/text$/.test(raw.path) || raw.path === '/personalityUpdate/text' || /^\/facts\/(?:0|[1-9]\d*)\/disclosures\/(?:0|[1-9]\d*)\/method$/.test(raw.path)
      if (!editable || !current.exists || typeof current.value !== 'string' || typeof raw.value !== 'string') reject('PATCH_PATH_FORBIDDEN', 'replace 仅允许已有的同类型可编辑文本叶值；数字及容器禁止替换。', index, raw.path)
    }
    try { jsonPatch.applyOperation(working, structuredClone(raw) as Operation, true, true, true, index) }
    catch { reject(raw.op === 'test' ? 'PATCH_TEST_FAILED' : 'INVALID_PATCH', raw.op === 'test' ? 'test 比较失败，整批未保存。' : '补丁无效，整批未保存。', index, raw.path) }
  }
  return validateProposal(working, draft, facts)
}

const integer = z.number().int().safe()
const money = integer.nonnegative()
export const aiChangeSchema = z.object({
  target: z.literal('ai'), includeInKey: proposalSchema.shape.includeInKey, includeInFamilyTalk: proposalSchema.shape.includeInFamilyTalk,
  values: z.array(z.object({ group: z.enum(['abilities', 'specialities', 'state', 'relationships']), key: z.string(), label: z.string(), before: integer, after: integer, proposed: integer, limited: integer, adjusted: integer, delta: integer, sourceMessageIds: sources }).strict()),
  personality: z.object({ before: z.string(), after: z.string().max(2000), text: z.string(), sourceMessageIds: sources }).strict().nullable(),
  relationshipNotes: proposalSchema.shape.relationshipNotes,
  eventOutcome: eventProposalSchema.optional(),
  jobPay: z.object({ before: money, after: money, delta: integer.min(90).max(375), proposed: integer, limited: integer.min(150).max(375), pressureFactor: z.union([z.literal(1), z.literal(0.8), z.literal(0.6)]), sourceMessageIds: sources,
    stress: z.object({ before: integer.min(0).max(100), after: integer.min(0).max(100), delta: integer.min(0).max(5), proposed: integer.optional() }).strict(),
  }).strict().refine(p => p.after - p.before === p.delta && p.stress.after - p.stress.before === p.stress.delta, '工作实际变化不一致').optional(),
}).strict().refine(c => c.values.every(v => v.after - v.before === v.delta), '实际变化不一致')
export type AiChange = z.infer<typeof aiChangeSchema>
export function normalizeProposal(run: RunState, draft: InteractionDraft, proposal: SettlementProposal): AiChange {
  if (proposal.eventOutcome) {
    try { advanceEventChain(run, proposal.eventOutcome.outcome, draft.id) }
    catch { reject('INVALID_PROPOSAL', '当前节点与已确认前情、月份或未解决问题不一致。请核对前情；含糊的同意请返聊澄清。') }
  }
  const values: AiChange['values'] = []
  for (const [group, rows] of Object.entries(proposal.deltas) as [keyof SettlementProposal['deltas'], Record<string, z.infer<typeof deltaSchema>>][]) for (const [key, row] of Object.entries(rows)) {
    if (isWorkActivity(draft.activityId) && group === 'state' && key === 'stress') continue
    const limit = group === 'abilities' ? 2 : group === 'specialities' ? 5 : group === 'relationships' ? 20 : ['stress', 'mood'].includes(key) ? 10 : 3
    const before = group === 'abilities' ? run.daughter.abilities[key as keyof typeof abilities] : group === 'specialities' ? run.daughter.specialties[key as keyof typeof specialties] : group === 'relationships' ? key === 'parent' ? run.daughter.parentBond : run.relationships[key as keyof typeof npcNames].affection : run.daughter[key as typeof stateKeys[number]]
    const label = group === 'abilities' ? abilities[key as keyof typeof abilities] : group === 'specialities' ? specialties[key as keyof typeof specialties] : group === 'relationships' ? key === 'parent' ? '亲子感情' : npcNames[key as keyof typeof npcNames] + '好感' : { stress: '压力', mood: '心情', rebelliousness: '叛逆', goodness: '善恶' }[key as typeof stateKeys[number]]
    const limited = Math.max(-limit, Math.min(limit, row.delta)), adjusted = group === 'relationships' && limited > 0 && draft.startContext.policy === 'considerate' ? Math.floor(limited * 1.2 + 0.5) : limited
    const after = Math.max(group === 'state' && key === 'goodness' ? -100 : 0, Math.min(group === 'state' ? 100 : 1000, before + adjusted))
    values.push({ group, key, label, before, after, proposed: row.delta, limited, adjusted, delta: after - before, sourceMessageIds: [...row.sourceMessageIds] })
  }
  const personality = proposal.personalityUpdate ? { ...proposal.personalityUpdate, before: run.daughter.personality, after: proposal.personalityUpdate.text } : null
  let jobPay: AiChange['jobPay']
  if (isWorkActivity(draft.activityId) && proposal.jobPay) {
    const [min, max] = workActivities[draft.activityId].aiPay, proposed = proposal.jobPay.amount
    const limited = Math.max(min, Math.min(max, proposed)), factor = pressureFactor(draft.startContext.stress), delta = Math.floor(limited * factor + 0.5)
    const before = run.daughter.stress, after = Math.min(100, before + 5)
    if (!Number.isSafeInteger(run.money + delta)) reject('INVALID_PROPOSAL', '金币将超过可保存的整数范围。')
    jobPay = { before: run.money, after: run.money + delta, delta, proposed, limited, pressureFactor: factor, sourceMessageIds: proposal.jobPay.sourceMessageIds, stress: { before, after, delta: after - before, ...(proposal.deltas.state.stress ? { proposed: proposal.deltas.state.stress.delta } : {}) } }
  }
  return aiChangeSchema.parse({ target: 'ai', ...(proposal.includeInKey !== undefined ? { includeInKey: proposal.includeInKey } : {}), ...(proposal.includeInFamilyTalk !== undefined ? { includeInFamilyTalk: proposal.includeInFamilyTalk } : {}), values, personality, relationshipNotes: proposal.relationshipNotes, ...(jobPay ? { jobPay } : {}), ...(proposal.eventOutcome ? { eventOutcome: proposal.eventOutcome } : {}) })
}

export function proposalPreview(run: RunState, draft: InteractionDraft, proposal: SettlementProposal, facts: Fact[], ids: { id: string; recordId: string; factIds: string[] }, runRevision: number, proposalVersion: number): SettlementPreview {
  const checked = validateProposal(proposal, draft, facts)
  if (ids.factIds.length !== checked.facts.length || !unique(ids.factIds)) reject('INVALID_PROPOSAL', '事实标识与候选不一致。')
  return {
    id: ids.id, recordId: ids.recordId, contentRevision: draft.contentRevision, runRevision, proposalVersion,
    cost: { ...draft.reservation }, summary: checked.summary, change: normalizeProposal(run, draft, checked),
    facts: checked.facts.map((fact, index) => ({ ...fact, id: ids.factIds[index]!, runId: run.runId, sourceRecordId: ids.recordId, disclosures: fact.disclosures.map(d => ({ ...d, sourceRecordId: ids.recordId })) })),
  }
}
export function applyAiChange(run: RunState, change: AiChange, recordId: string): RunState {
  const next = structuredClone(run)
  if (change.eventOutcome) next.chains[eventChainId(change.eventOutcome.outcome.nodeId)] = advanceEventChain(run, change.eventOutcome.outcome, recordId)
  if (change.jobPay) { next.money = change.jobPay.after; next.daughter.stress = change.jobPay.stress.after }
  for (const row of change.values) {
    if (row.group === 'abilities') next.daughter.abilities[row.key as keyof typeof abilities] = row.after
    else if (row.group === 'specialities') next.daughter.specialties[row.key as keyof typeof specialties] = row.after
    else if (row.group === 'state') next.daughter[row.key as typeof stateKeys[number]] = row.after
    else if (row.key === 'parent') next.daughter.parentBond = row.after
    else next.relationships[row.key as keyof typeof npcNames].affection = row.after
  }
  if (change.personality) { next.daughter.personality = change.personality.after; next.daughter.personalitySourceIds.push(recordId) }
  const targets = new Set([...change.values.filter(v => v.group === 'relationships').map(v => v.key), ...change.relationshipNotes.map(n => n.target)])
  for (const target of targets) {
    const text = change.relationshipNotes.find(n => n.target === target)?.text
    if (target === 'parent') { if (text) next.daughter.parentBondNotes = text; next.daughter.parentBondSourceIds.push(recordId) }
    else { const relation = next.relationships[target as keyof typeof npcNames]; if (text) relation.notes = text; relation.sourceIds.push(recordId) }
  }
  return next
}
export function clearProposal(draft: InteractionDraft): InteractionDraft {
  const { proposalContextId: _, proposalSettingsRevision: __, settlementTrace: ___, proposalOperationId: ____, ...rest } = draft
  return { ...rest, stage: 'dialogue', proposal: null, preview: null }
}
