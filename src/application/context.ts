import { z } from 'zod'
import { toolDefinitions } from '../ai/toolDefinitions'
import { tool, type ToolSet } from 'ai'
import type { ModelRequest } from '../ai/adapter'
import { activities } from '../content/activities'
import { policies } from '../content/courses'
import { buildContext, contextMessages, validateActivation, validateWorldCursor, type ContextInput } from '../ai/contextPlan'
import { projectPrompt } from '../ai/promptView'
import { resolveModel, type AiSettings, type ModelGroup } from '../ai/settings'
import type { SaveSnapshot } from '../domain/save'
import type { Command } from '../domain/state'
import { AppError } from '../domain/errors'
import { captureSave } from '../persistence/saves'
import { commitResult } from '../persistence/repository'
import { requireLandscape } from './game'
import { isWorkActivity, workActivities } from '../content/work'
import { proposalPaths, draftTarget } from '../domain/proposal'
import { eventActivities, eventPremises } from '../content/events'
import { modelRefs } from '../domain/modelRefs'
import { queryTools, querySchemas } from './queries'
import { submitTool } from './settlement'
import { memoryProjection, validateCompression } from '../domain/memory'

export async function requestInputBytes(request: ModelRequest) {
  const tools = await toolDefinitions(request.tools)
  return new TextEncoder().encode(JSON.stringify({ system: request.systemPrefix, messages: request.messages, tools, toolChoice: request.toolChoice })).length
}

export function validateContextState(data: SaveSnapshot) {
  if (data.draft) validateCompression(data.draft)
  for (const cursor of Object.values(data.run.contextActivation)) validateWorldCursor(cursor)
  const context = data.draft?.context
  if (!context) return
  validateWorldCursor(context.entry)
  let cursor = context.entry
  const ids = new Set<string>()
  for (const request of context.requests) {
    if (ids.has(request.activation.contextRequestId) || JSON.stringify(cursor) !== JSON.stringify(request.activation.cursorBefore)) throw new Error('上下文请求序列不一致。')
    ids.add(request.activation.contextRequestId)
    const userIndex = data.draft!.messages.findIndex(message => message.id === request.activation.triggerWindow.currentUserMessageId)
    validateActivation(request.activation, userIndex < 0 ? [] : data.draft!.messages.slice(0, userIndex + 1))
    cursor = request.activation.cursorAfter
  }
  if (JSON.stringify(cursor) !== JSON.stringify(data.run.contextActivation.narrative)) throw new Error('互动与进度激活游标不一致。')
  if (data.draft?.mode === 'ai') {
    const users = data.draft.messages.filter(message => message.role === 'user')
    const windows = context.requests.filter(r => r.group === 'dialogue').map(request => request.activation.triggerWindow.currentUserMessageId)
    const completedTurns = users.length - (data.draft.messages.at(-1)?.role === 'user' ? 1 : 0)
    if (windows.length > users.length || windows.length < completedTurns || windows.some((id, i) => id !== users[i]?.id)) throw new Error('AI 对话与请求窗口不一致。')
    let latestUser: string | undefined
    for (const request of context.requests) {
      const id = request.activation.triggerWindow.currentUserMessageId
      if (request.group === 'dialogue') latestUser = id
      else if (!id || id !== latestUser || data.draft.messages[data.draft.messages.findIndex(m => m.id === id) + 1]?.role !== 'assistant') throw new Error('结算窗口须复用已完成的最近玩家轮次。')
    }
    if (data.draft.proposal && (context.requests.at(-1)?.group !== 'settlement' || context.requests.at(-1)?.activation.contextRequestId !== data.draft.proposalContextId)) throw new Error('候选不属于当前结算请求。')
  }
}
function taskTools(group: ModelGroup): ToolSet | undefined {
  if (group === 'clothing') return undefined
  return group === 'dialogue' ? queryTools : { ...queryTools, query_data: tool({ inputSchema: querySchemas.query_data, description: queryTools.query_data.description + ' 结算还可查 /proposal、/preview 和各字段允许的提议。' }), submit_draft: submitTool }
}
export function contextInput(data: SaveSnapshot, group: ModelGroup, contextRequestId: string, tools: ToolSet | undefined = taskTools(group)): ContextInput {
  validateContextState(data)
  const { run, garments, history, facts } = data
  const refs = modelRefs(history, data.draft)
  const settling = group === 'settlement'
  const draft = group === 'clothing' ? null : data.draft
  const stored = draft?.context?.requests.find(request => request.activation.contextRequestId === contextRequestId)
  if (stored && stored.group !== group) throw new Error('逻辑请求不能更改模型分组。')
  if (stored && draft?.context?.requests.at(-1) !== stored) throw new Error('已有后续逻辑请求，不能续接旧请求。')
  const garment = garments.find(row => row.garmentId === run.equippedGarmentId)
  if (!garment) throw new Error('当前穿着资源缺失。')
  const allowedResults = draft && settling ? [`预占 ${draft.reservation.actionPoints} 行动点，确认后一次扣除；未确认候选不生效。Q49限幅，关系正向体贴一次；无依据不给收益。`, `可写路径：${proposalPaths(draft).join('、')}。query_data 可查各字段 Schema／来源要求。禁止物品、额外费用、长期NPC、正式任务和越过作者节点；关系仅当前参与者，亲子变化须明确家庭相关依据。`] : []
  if (draft && settling) allowedResults.push(draft.event ? '本节点确认后，summary 自动归入相应角色的羁绊经历，不写入女儿的重要经历。' : '始终给出本次 summary。由你决定其是否值得长期收录在女儿的重要经历：值得时 add /includeInKey，值为 true；否则省略。事实、关系和数值变化不会自动收录总结。')
  if (settling && draft?.activityId === 'talk_parent') allowedResults.push('若总结更适合家长的亲子核心对话，用 add /includeInFamilyTalk，值为 true，代替 /includeInKey。最多选一栏；普通闲聊两项都省略。')
  const details: Record<string, unknown> = {}
  if (draft && !settling) {
    allowedResults.push(`预占 ${draft.reservation.actionPoints} 行动点。本轮只能查询和叙事，不得提交或发放收益。`)
    if (isWorkActivity(draft.activityId)) allowedResults.push(`本次工作折算前报酬范围 ${workActivities[draft.activityId].aiPay.join('–')} 币，由结算确定。`)
  }
  if (settling && draft && isWorkActivity(draft.activityId)) allowedResults.push(`必须提交 jobPay：折算前报酬限制 ${workActivities[draft.activityId].aiPay.join('–')} 币，再乘工作开始时压力 ${draft.startContext.stress} 对应系数并四舍五入；结束压力固定 +5 覆盖AI压力提议，其他允许指标按Q49。固定回退正常报酬 ${workActivities[draft.activityId].basePay} 币。`)
  if (draft?.activityId === 'explore_river') allowedResults.push('普通河岸探索可叙述临时路人与环境，不发金币／物品，不建立长期NPC／正式任务。只有最终确认推进遭遇轮换；固定回退使用当前合法固定遭遇。')
  if (draft?.event) {
    const node = draft.event.nodeId, chain = run.chains[eventActivities[node].chainId]
    allowedResults.push(`当前作者节点 ${node}：${eventPremises[node]}`, `仅使用已确认前情（见 details.confirmedEvents）。地点已由本地确定，不能变更；只能完成当前节点，不预演后续。`);
    details.confirmedEvents = refs.convert(chain.submitted)
    if (settling) details.eventOutcome = draftTarget(draft, '/eventOutcome')
    if (settling) allowedResults.push(`必须提交当前结果（见 details.eventOutcome）。不发金币物品，数值按Q49且需独立来源，不套固定奖励。语义不明确先返聊澄清，不推定全员同意；礼貌退出确认扣1点并结束本链，暂缓或放弃不扣点、不写正式事实。`)
  }
  const memory = memoryProjection(run, history, facts, { participants: draft?.participantIds ?? [], location: draft?.locationId ?? '', text: draft?.messages.at(-1)?.text ?? '' }, refs)
  return {
    group, contextRequestId, tools, cursor: run.contextActivation[group === 'clothing' ? 'clothing' : 'narrative'], snapshot: stored?.activation,
    nextMessageNo: Math.max(refs.lastMessageNo, run.lastMessageNo ?? 0) + 1, messageNo: id => refs.number('message', id), view: projectPrompt(run, garment, history, facts, refs, memory.eventSummary), messages: draft?.messages ?? [], customGuide: run.narrationPreferences.customGuide,
    compression: draft?.compression,
    coreFacts: group === 'clothing' ? [] : memory.coreFacts,
    marginalMemories: group === 'clothing' ? [] : memory.marginal,
    task: { activity: draft ? activities[draft.activityId].title : group === 'clothing' ? '服装上下文检查' : '上下文检查', location: draft?.locationId ?? '', participants: draft?.participantIds ?? [], playerRole: draft?.playerRole ?? 'parent', policy: run.policy ? policies[run.policy].name : '本月尚未确认', familyLife: run.profile.familyLife, allowedResults, ...(draft?.event ? { details } : {}) },
  }
}
export async function fitContext(input: ContextInput, limits: { maxInputBytes: number; maxOutputTokens: number }) {
  const marginalMemories = [...(input.marginalMemories ?? [])]
  for (;;) {
    const built = await buildContext({ ...input, marginalMemories })
    const request = { task: input.group, systemPrefix: built.plan.systemPrefix, messages: contextMessages(built.plan), tools: input.tools, maxOutputTokens: limits.maxOutputTokens }
    const bytes = await requestInputBytes(request)
    if (bytes <= limits.maxInputBytes) return { ...built, request, bytes }
    if (!marginalMemories.length) throw new AppError('AI_CONFIG_INVALID', '核心事实、必发 WORLD 与有效聊天仍超过输入预算；未静默删除。请缩短附加指示、主动整理记忆，或结束本段互动；结算仍需完整原文，可改用固定回退。')
    marginalMemories.pop()
  }
}
// The actual senders in 13/15 call this only after player intent and before transport.
export async function prepareNarrativeRequest(command: Command, id: string, group: 'dialogue' | 'settlement', settings: AiSettings, limits: { maxInputBytes: number; maxOutputTokens: number }, landscape: () => boolean, tools?: ToolSet, signal?: AbortSignal) {
  requireLandscape(landscape())
  z.uuid().parse(id)
  const config = resolveModel(settings, group)
  z.object({ maxInputBytes: z.number().int().positive().safe(), maxOutputTokens: z.number().int().positive().safe() }).strict().parse(limits)
  if (Object.values(tools ?? {}).some(tool => tool.execute)) throw new AppError('AI_CONFIG_INVALID', '工具执行须由应用调度。')
  const data = await captureSave(command.runId)
  if (!data.draft || data.draft.stage !== 'dialogue' || data.run.phase !== 'free_action') throw new AppError('INTERACTION_MISSING', '请先打开可继续的互动。')
  const built = await fitContext(contextInput(data, group, id, tools), limits)
  if (data.draft.mode === 'ai' && !built.snapshot.triggerWindow.currentUserMessageId) throw new AppError('AI_INCOMPLETE', '请先发送第一条玩家消息。')
  const request = built.request
  requireLandscape(landscape())
  let wrote = false
  const outcome = await commitResult(command, (run, draft) => {
    requireLandscape(landscape())
    if (!run || !draft || draft.id !== data.draft!.id || draft.contentRevision !== data.draft!.contentRevision || run.revision !== data.run.revision) throw new AppError('STALE_REVISION', '准备期间互动已改变，请重新读取。')
    wrote = true
    const context = draft.context ?? { entry: run.contextActivation.narrative, requests: [] }
    if (context.requests.some(row => row.activation.contextRequestId === id)) return { run, result: { kind: 'interaction', interactionId: draft.id } }
    return { run: { ...run, contextActivation: { ...run.contextActivation, narrative: built.snapshot.cursorAfter } }, draft: { ...draft, context: { ...context, requests: [...context.requests, { group, activation: built.snapshot }] } }, result: { kind: 'interaction', interactionId: draft.id } }
  }, false, signal)
  // A repeated command receipt must not authorize sending a different logical request.
  const saved = await captureSave(command.runId)
  if (saved.draft?.id !== data.draft.id || !saved.draft.context?.requests.some(row => row.activation.contextRequestId === id)) throw new AppError('INTERACTION_MISSING', '请求已撤销或命令标识已用于其他请求。')
  if (outcome.run.revision !== data.run.revision + (wrote ? 1 : 0) || saved.run.revision !== outcome.run.revision || saved.draft.contentRevision !== data.draft.contentRevision || saved.draft.stage !== data.draft.stage || saved.draft.context.requests.at(-1)?.activation.contextRequestId !== id) throw new AppError('STALE_REVISION', '准备期间进度或请求已改变，旧上下文不能发送。')
  return { ...built, config, request, run: outcome.run }
}
