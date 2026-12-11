import { z } from 'zod'
import { eventNodeSchema, eventChoiceSchema, eventChangeSchema } from './events'
import { interactionContextSchema } from './context'
import { characterIdSchema, factSchema } from './facts'
import { aiChangeSchema, proposalSchema } from './proposal'
import { chatCompressionSchema } from './memory'
export { characterIdSchema, factSchema, type Fact } from './facts'

export const conversationIdSchema = z.enum(['talk_parent', 'talk_jocelyn', 'talk_hudson', 'talk_berenice'])
export type ConversationId = z.infer<typeof conversationIdSchema>
export const workIdSchema = z.enum(['work_market', 'work_library', 'work_sketch'])
export type WorkId = z.infer<typeof workIdSchema>
export const aiActivityIdSchema = z.enum([...conversationIdSchema.options, ...workIdSchema.options, 'explore_river', ...eventNodeSchema.options])
export const activityIdSchema = z.enum([...conversationIdSchema.options, ...workIdSchema.options, 'explore_river', ...eventNodeSchema.options])
export type ActivityId = z.infer<typeof activityIdSchema>
export const explorationChoiceSchema = z.enum(['observe_plants', 'enjoy_view', 'collect_pages', 'walk_around', 'rescue_fish', 'observe_fish', 'leave'])
export type ExplorationChoice = z.infer<typeof explorationChoiceSchema>
const relationTarget = z.enum(['parent', 'jocelyn', 'hudson', 'berenice'])
// Audit JSON stays textual so model-controlled nesting cannot break portable-save structure limits.
const boundedJson = z.string().max(256 * 1024).refine(value => { try { JSON.parse(value); return true } catch { return false } }, '工具记录必须是有效 JSON 文本')
export const maxToolCalls = 16
export const toolTraceSchema = z.object({ requests: z.number().int().min(1).max(maxToolCalls + 1), calls: z.array(z.object({ request: z.number().int().min(1).max(maxToolCalls), requestId: z.uuid(), toolCallId: z.string().min(1).max(200), toolName: z.string().min(1).max(200), input: boundedJson, result: boundedJson, stepText: z.string().max(8000).optional() }).strict()).max(maxToolCalls) }).strict().refine(trace => trace.requests <= trace.calls.length + 1 && trace.calls.every(call => call.request <= trace.requests), '工具记录请求序号无效')
export type ToolTrace = z.infer<typeof toolTraceSchema>
export const messageSchema = z.object({
  id: z.uuid(), modelNo: z.number().int().positive().safe().optional(), role: z.enum(['user', 'assistant']), speakerId: z.enum(['narrator', ...characterIdSchema.options]),
  speakerName: z.string().min(1), text: z.string().min(1).max(8000), createdAt: z.number().int().nonnegative(),
  toolTrace: toolTraceSchema.optional(),
}).strict().refine(message => !message.toolTrace || message.role === 'assistant', '玩家输入不能携带工具轨迹')
export type CompleteMessage = z.infer<typeof messageSchema>
export function hasDialogueReply(messages: readonly Pick<CompleteMessage, 'role'>[]) {
  return messages.at(-2)?.role === 'user' && messages.at(-1)?.role === 'assistant'
}
const reservationSchema = z.object({ actionPoints: z.number().int().min(0).max(6), money: z.number().int().nonnegative() }).strict()
const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const workChange = z.object({
  target: z.literal('money'), before: money, delta: z.number().int().min(120).max(300), after: money,
  basePay: z.union([z.literal(200), z.literal(300)]), pressureFactor: z.union([z.literal(1), z.literal(0.8), z.literal(0.6)]),
  stress: z.object({ before: z.number().int().min(0).max(100), delta: z.number().int().min(0).max(5), after: z.number().int().min(0).max(100) }).strict(),
}).strict()
const boundedChange = (min: number, max: number, gain: number) => z.object({ before: z.number().int().min(min).max(max), after: z.number().int().min(min).max(max), delta: z.number().int().min(0).max(gain) }).strict()
const explorationChange = z.object({
  target: z.literal('exploration'), cursorBefore: z.number().int().min(0).max(2), cursorAfter: z.number().int().min(0).max(2),
  perception: boundedChange(0, 1000, 1), mood: boundedChange(0, 100, 5), goodness: boundedChange(-100, 100, 1), stress: boundedChange(0, 100, 2),
}).strict()
export const previewSchema = z.object({
  id: z.uuid(), recordId: z.uuid(), contentRevision: z.number().int().positive(), runRevision: z.number().int().positive(),
  change: z.discriminatedUnion('target', [z.object({ target: relationTarget, before: z.number().int().min(0).max(1000), delta: z.number().int().min(0).max(1), after: z.number().int().min(0).max(1000) }).strict(), workChange, explorationChange, eventChangeSchema, aiChangeSchema]),
  cost: reservationSchema, summary: z.string().min(1).max(4000), facts: z.array(factSchema).max(64), proposalVersion: z.number().int().positive().optional(),
}).strict().refine(p => p.change.target === 'ai' ? p.proposalVersion !== undefined : p.facts.length === 1 && p.proposalVersion === undefined, '预览种类与版本不一致')
  .refine(({ change }) => change.target === 'ai' ? true : change.target === 'event' ? change.nodeId === change.outcome.nodeId && change.relationships.every(c => c.after - c.before === c.delta) : change.target === 'exploration'
  ? change.cursorAfter === (change.cursorBefore + 1) % 3 && [change.perception, change.mood, change.goodness, change.stress].every(c => c.after - c.before === c.delta)
  : change.after - change.before === change.delta && (change.target !== 'money' || change.stress.after - change.stress.before === change.stress.delta), '预览增量不一致')
export type SettlementPreview = z.infer<typeof previewSchema>
export const draftSchema = z.object({
  id: z.uuid(), runId: z.uuid(), contentRevision: z.number().int().positive(), activityId: activityIdSchema,
  locationId: z.enum(['home', 'academy', 'market', 'windmill_square', 'riverbank']), playerRole: z.enum(['parent', 'daughter']), participantIds: z.array(characterIdSchema).min(1),
  exploration: z.object({ cursor: z.number().int().min(0).max(2), choice: explorationChoiceSchema.nullable() }).strict().optional(),
  event: z.object({ nodeId: eventNodeSchema, choice: eventChoiceSchema.nullable() }).strict().optional(),
  mode: z.enum(['fixed', 'ai']), stage: z.enum(['dialogue', 'preview']),
  context: interactionContextSchema.optional(),
  compression: chatCompressionSchema.optional(),
  proposal: proposalSchema.nullable().optional(), proposalVersion: z.number().int().nonnegative().optional(),
  proposalContextId: z.uuid().optional(), proposalOperationId: z.uuid().optional(), proposalSettingsRevision: z.number().int().nonnegative().optional(), settlementTrace: toolTraceSchema.optional(),
  startContext: z.object({ monthIndex: z.number().int().min(0).max(5), stress: z.number().int().min(0).max(100), policy: z.enum(['independent', 'considerate', 'curious']) }).strict(),
  reservation: reservationSchema, messages: z.array(messageSchema), preview: previewSchema.nullable(),
}).strict().refine(d => d.mode === 'ai' ? (d.stage !== 'preview' || !!d.preview) && !!d.proposal === !!d.preview && (!d.preview || (d.preview.change.target === 'ai' && d.preview.proposalVersion === d.proposalVersion && !!d.proposalContextId && d.proposalSettingsRevision !== undefined)) : (d.stage === 'preview') === !!d.preview && !d.proposal && d.preview?.change.target !== 'ai', '互动阶段与预览不一致')
  .refine(d => {
    if (d.mode !== 'ai' || d.stage !== 'preview') return true
    const trace = d.settlementTrace, calls = trace?.calls.filter(call => call.toolName === 'submit_draft') ?? []
    if (!trace || !calls.length || trace.calls.some(call => call.request >= trace.requests)) return false
    return JSON.parse(calls.at(-1)!.result)?.ok === true && calls.some(call => { const result = JSON.parse(call.result); return result?.ok === true && result.proposalVersion === d.proposalVersion })
  }, 'AI 预览需要成功提交及后续正常结束的工具轨迹')
  .refine(d => d.mode === 'ai' ? aiActivityIdSchema.safeParse(d.activityId).success && !!d.context && !d.exploration?.choice && !d.event?.choice && !d.messages[0]?.toolTrace && d.messages.every((m, i) => m.role !== d.messages[i - 1]?.role && m.speakerId === (m.role === 'assistant' ? 'narrator' : d.playerRole)) : d.messages.length > 0, 'AI 对话序列或活动不一致')
  .refine(d => (d.activityId === 'explore_river') === !!d.exploration, '探索草稿与活动不一致')
  .refine(d => eventNodeSchema.safeParse(d.activityId).success === !!d.event && (!d.event || d.event.nodeId === d.activityId), '节点草稿与活动不一致')
export type InteractionDraft = z.infer<typeof draftSchema>
export type CommandResult = { kind: 'daily'; recordId: string; feedback: string } | { kind: 'interaction'; interactionId: string } | { kind: 'preview'; interactionId: string; candidateId: string } | { kind: 'record'; recordId: string } | { kind: 'abandoned'; interactionId: string }
