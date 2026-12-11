import { z } from 'zod'
import type { ModelMessage, ToolSet, TypedToolCall } from 'ai'
import { startRequest, stopRequests } from '../ai/requestLifetime'
import { conversationIdSchema, hasDialogueReply, maxToolCalls, messageSchema, toolTraceSchema, type ToolTrace, type InteractionDraft } from '../domain/interaction'
import { AppError } from '../domain/errors'
import type { Command, RunState } from '../domain/state'
import { fixedConversation } from '../content/conversations'
import { fixedWork, isWorkActivity } from '../content/work'
import { encounters, explorationMessages } from '../content/exploration'
import { eventMessages, eventOpening } from '../content/events'
import { loadAiSettings } from '../persistence/ai-settings'
import { captureSave } from '../persistence/saves'
import { commitResult, readGameProjection, clearCandidates } from '../persistence/repository'
import { prepareNarrativeRequest, requestInputBytes } from './context'
import { assertInteraction } from './interaction'
import { clearProposal } from '../domain/proposal'
import { openCandidate, submitCandidate } from './settlement'
import { requireLandscape } from './game'
import { modelRefs } from '../domain/modelRefs'
import { executeQuery } from './queries'

export const dialogueLimits = { maxInputBytes: 256 * 1024, maxOutputTokens: 2048 }
export type QueryProgress = ToolTrace & { status: string }
function canonical(value: unknown): string { return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v) }
function active(run: RunState | undefined, draft: InteractionDraft | undefined, id: string): asserts draft is InteractionDraft {
  if (!run || !draft || draft.id !== id || draft.mode !== 'ai' || draft.stage !== 'dialogue') throw new AppError('INTERACTION_MISSING', 'AI 互动已改变，请重新读取。')
  assertInteraction(run, draft, id, true)
}
const commandFor = (run: RunState): Command => ({ runId: run.runId, expectedRevision: run.revision, commandId: crypto.randomUUID() })

export async function regenerateReply(command: Command, id: string, landscape: () => boolean, signal?: AbortSignal) {
  requireLandscape(landscape()); if (!signal) stopRequests(command.runId)
  return commitResult(command, (run, draft) => {
    requireLandscape(landscape()); active(run, draft, id)
    if (!hasDialogueReply(draft.messages)) throw new AppError('AI_RESPONSE_INVALID', '只有尚未继续下一轮的最新完整回复可以重生成。')
    const last = draft.messages.at(-1)!
    const userId = draft.messages.at(-2)!.id
    const requests = draft.context!.requests.filter(r => r.group !== 'settlement' || r.activation.triggerWindow.currentUserMessageId !== userId)
    return { run: { ...run!, contextActivation: { ...run!.contextActivation, narrative: requests.at(-1)?.activation.cursorAfter ?? draft.context!.entry } }, draft: { ...clearProposal(draft), compression: undefined, context: { ...draft.context!, requests }, contentRevision: draft.contentRevision + 1, messages: draft.messages.slice(0, -1) }, revokeReplyId: last.id, revokeProposal: true, result: { kind: 'interaction', interactionId: id } }
  }, false, signal)
}
export async function fixedFallback(command: Command, id: string, landscape: () => boolean) {
  requireLandscape(landscape()); stopRequests(command.runId)
  return commitResult(command, (run, draft) => {
    requireLandscape(landscape()); active(run, draft, id)
    const entry = draft.context!.entry
    const messages = draft.event ? eventMessages(eventOpening(run!, draft.event.nodeId), run!) : isWorkActivity(draft.activityId) ? fixedWork(draft.activityId, run!) : draft.exploration ? explorationMessages(encounters[draft.exploration.cursor]!.opening, run!) : fixedConversation(conversationIdSchema.parse(draft.activityId), run!)
    return { run: { ...run!, contextActivation: { ...run!.contextActivation, narrative: entry } }, draft: { ...clearProposal(draft), compression: undefined, mode: 'fixed', contentRevision: draft.contentRevision + 1, messages, context: { entry, requests: [] } }, revokeDraftId: id, revokeProposal: true, result: { kind: 'interaction', interactionId: id } }
  })
}
export async function saveGuide(command: Command, id: string, input: unknown) {
  const customGuide = z.string().max(4000).parse(input)
  stopRequests(command.runId)
  return commitResult(command, (run, draft) => {
    active(run, draft, id)
    return { run: { ...run!, narrationPreferences: { customGuide } }, draft: { ...clearProposal(draft), contentRevision: draft.contentRevision + 1 }, revokeProposal: true, result: { kind: 'interaction', interactionId: id } }
  })
}

// null retries the last saved input; a string is a new player turn, saved before any transport.
export async function sendDialogue(command: Command, id: string, input: string | null, landscape: () => boolean, onPartial: (text: string) => void, transport: typeof fetch = fetch, onPersist: () => Promise<void> = async () => {}, operation: 'reply' | 'regenerate' | 'settle' = 'reply', onProgress: (progress: QueryProgress | undefined) => void = () => {}) {
  requireLandscape(landscape())
  const lifetime = startRequest(command.runId)
  const operationId = lifetime.requestId
  let settlementContextId: string | undefined, opened = false
  try {
    if (operation === 'regenerate') {
      if (input !== null) throw new AppError('AI_RESPONSE_INVALID', '重生成不能同时添加新输入。')
      command = commandFor((await regenerateReply(command, id, landscape, lifetime.signal)).run)
      lifetime.assertCurrent()
    }
    let data = await captureSave(command.runId)
    lifetime.assertCurrent(); active(data.run, data.draft ?? undefined, id)
    if (data.run.revision !== command.expectedRevision) throw new AppError('STALE_REVISION', '互动已改变，请重新读取后发送。')
    if (operation === 'settle') {
      if (input !== null || !hasDialogueReply(data.draft!.messages)) throw new AppError('AI_INCOMPLETE', '请先完成本轮对话，再生成结算预览。')
      await lifetime.protectCandidate()
      await commitResult(command, (run, current) => {
        lifetime.assertCurrent(); active(run, current, id)
        return { run: run!, draft: clearProposal(current), revokeProposal: true, result: { kind: 'interaction', interactionId: id } }
      }, false, lifetime.signal)
      data = await captureSave(command.runId)
    }
    if (input !== null) {
      const value = z.string().trim().min(1).max(8000).parse(input)
      await commitResult(command, (run, draft) => {
        lifetime.assertCurrent(); requireLandscape(landscape()); active(run, draft, id)
        if (draft.messages.at(-1)?.role === 'user') throw new AppError('AI_INCOMPLETE', '上一条输入尚未收到完整回复，请手动重试。')
        const message = messageSchema.parse({ id: crypto.randomUUID(), role: 'user', speakerId: draft.playerRole, speakerName: draft.playerRole === 'parent' ? run!.profile.parentName : run!.profile.daughterName, text: value, createdAt: Date.now() })
        return { run: run!, draft: { ...clearProposal(draft), contentRevision: draft.contentRevision + 1, messages: [...draft.messages, message] }, revokeProposal: true, result: { kind: 'interaction', interactionId: id } }
      })
      data = await captureSave(command.runId)
    }
    lifetime.assertCurrent(); active(data.run, data.draft ?? undefined, id)
    const draft = data.draft!, last = draft.messages.at(-1)
    if (operation !== 'settle' && last?.role !== 'user') throw new AppError('AI_INCOMPLETE', '没有等待回复的玩家输入。')
    const settings = await loadAiSettings()
    lifetime.assertCurrent()
    const group = operation === 'settle' ? 'settlement' : 'dialogue', previous = draft.context!.requests.at(-1)
    const userId = [...draft.messages].reverse().find(m => m.role === 'user')!.id
    const contextId = previous?.group === group && previous.activation.triggerWindow.currentUserMessageId === userId ? previous.activation.contextRequestId : crypto.randomUUID()
    if (operation === 'settle') settlementContextId = contextId
    const prepared = await prepareNarrativeRequest(commandFor(data.run), contextId, group, settings.settings, dialogueLimits, landscape, undefined, lifetime.signal)
    let expectedRun = prepared.run, lastSubmitSucceeded = false
    await onPersist()
    const { streamModel } = await import('../ai/adapter')
    const valid = async (requestId = lifetime.requestId) => {
      lifetime.assertCurrent(requestId)
      const [current, config] = await Promise.all([readGameProjection(command.runId), loadAiSettings()])
      lifetime.assertCurrent(requestId)
      if (config.revision !== settings.revision || current.run?.revision !== expectedRun.revision || current.draft?.id !== id || current.draft.contentRevision !== draft.contentRevision || current.draft.mode !== 'ai' || current.draft.stage !== 'dialogue') throw new AppError('STALE_REVISION', '设置或互动已改变；本次迟到响应已丢弃，请手动重试。')
    }
    data = await captureSave(command.runId)
    const refs = modelRefs(data.history, data.draft)
    const continuation: ModelMessage[] = [], trace: ToolTrace = { requests: 0, calls: [] }
    for (let step = 1; ; step++) {
      let text = ''
      const requestId = step === 1 ? lifetime.requestId : lifetime.nextRequest()
      const receipts = new Map<string, { identity: string; result: Record<string, unknown> }>()
      await valid(requestId); requireLandscape(landscape())
      const closing = trace.calls.length === maxToolCalls
      const request = { ...prepared.request, toolChoice: closing ? 'none' as const : undefined, messages: [...prepared.request.messages, ...continuation] }
      if (await requestInputBytes(request) > dialogueLimits.maxInputBytes) throw new AppError('AI_BUDGET_EXCEEDED', '工具续接超过输入预算；没有裁剪原文或工具配对。请手动重新请求。')
      await valid(requestId); requireLandscape(landscape())
      const calls: TypedToolCall<ToolSet>[] = []
      let response: ModelMessage[] | undefined
      for await (const event of streamModel(prepared.config, request, lifetime.signal, (url, init) => {
        trace.requests = step
        onProgress({ ...trace, calls: [...trace.calls], status: closing ? '工具次数已用完，正在生成最终回复' : `正在发送第 ${step} 次模型请求` })
        return transport(url, init)
      })) {
        await valid(requestId)
        if (event.type === 'failed') throw event.error
        if (event.type === 'toolCallComplete') calls.push(event.call)
        if (event.type === 'textDelta') {
          text += event.text
          if (text.length > 8000) throw new AppError('AI_RESPONSE_INVALID', '回复超过 8000 字符，未保存半截内容；请调整指示后手动重试。')
          if (operation !== 'settle') onPartial(text)
        }
        if (event.type === 'completed') response = event.messages
      }
      if (!response) throw new AppError('AI_INCOMPLETE', '请求未正常结束；请手动重试。')
      if (!calls.length) {
        await valid(requestId); requireLandscape(landscape())
        if (operation === 'settle') {
          if (!lastSubmitSucceeded) throw new AppError('PREVIEW_INVALID', '最后一次提交未成功，没有开放结算预览。请手动重试或继续对话。')
          await openCandidate(commandFor(expectedRun), id, contextId, trace, landscape, lifetime.signal, () => lifetime.assertCurrent(requestId))
          opened = true; return
        }
        if (!text.trim()) throw new AppError('AI_INCOMPLETE', '模型没有返回可见的完整回复。')
        const message = messageSchema.parse({ id: crypto.randomUUID(), role: 'assistant', speakerId: 'narrator', speakerName: '叙事', text, createdAt: Date.now(), toolTrace: trace })
        await commitResult(commandFor(expectedRun), (run, current) => {
          lifetime.assertCurrent(requestId); active(run, current, id)
          if (current.contentRevision !== draft.contentRevision || current.messages.at(-1)?.id !== last!.id) throw new AppError('STALE_REVISION', '回复对应的对话已改变。')
          return { run: run!, draft: { ...current, contentRevision: current.contentRevision + 1, messages: [...current.messages, message] }, result: { kind: 'interaction', interactionId: id } }
        }, false, lifetime.signal)
        return
      }
      // Replace SDK-generated validation errors with application errors, retaining native assistant/opaque parts.
      onPartial('')
      continuation.push(...response.filter(message => message.role === 'assistant'))
      const results: Extract<ModelMessage, { role: 'tool' }>['content'] = []
      for (const call of calls) {
        await valid(requestId); requireLandscape(landscape())
        if (trace.calls.length >= maxToolCalls) throw new AppError('AI_BUDGET_EXCEEDED', `模型请求了超过 ${maxToolCalls} 次的工具调用；超出的调用未执行。请手动重试。`)
        if (call.providerExecuted || !call.toolCallId || call.toolCallId.length > 200 || !call.toolName || call.toolName.length > 200 || (call.toolName !== 'submit_draft' && JSON.stringify(call.input).length > 16000) || JSON.stringify(call.input).length > 256 * 1024) throw new AppError('AI_RESPONSE_INVALID', '工具调用标识、来源或参数大小无效。')
        const identity = canonical({ name: call.toolName, input: call.input }), old = receipts.get(call.toolCallId)
        if (old && old.identity !== identity) throw new AppError('TOOL_CALL_CONFLICT', '同一调用 ID 带有不同参数；本次操作已停止。')
        const target = call.input && typeof call.input === 'object' ? call.input as Record<string, unknown> : {}
        const record = call.toolName === 'read_history' && data.history.find(row => refs.number('record', row.recordId) === target.recordId)
        const status = call.toolName === 'submit_draft' ? '正在校验完整结算候选，尚未生效' : call.toolName === 'read_history' && record ? `正在查阅第 ${record.monthIndex + 1} 月经历` : call.toolName === 'query_data' ? `正在查询 ${String(target.path ?? '')}` : '正在检索或检查工具参数'
        onProgress({ ...trace, calls: [...trace.calls], status })
        await valid(requestId); requireLandscape(landscape())
        let result = old?.result
        if (!result && operation === 'settle' && call.toolName === 'submit_draft') {
          const submitted = await submitCandidate(commandFor(expectedRun), id, call.input, contextId, operationId, settings.revision, landscape, lifetime.signal, () => lifetime.assertCurrent(requestId))
          expectedRun = submitted.run; result = submitted.result
          data = await captureSave(command.runId)
          await valid(requestId)
        }
        result ??= executeQuery(data, call.toolName, call.input, operation === 'settle', refs)
        if (call.toolName === 'submit_draft') lastSubmitSucceeded = result.ok === true
        receipts.set(call.toolCallId, { identity, result })
        trace.calls.push({ request: step, requestId, toolCallId: call.toolCallId, toolName: call.toolName, input: JSON.stringify(call.input), result: JSON.stringify(result), ...(text ? { stepText: text } : {}) }); text = ''
        toolTraceSchema.parse(trace)
        results.push({ type: 'tool-result', toolCallId: call.toolCallId, toolName: call.toolName, output: { type: result.ok === false ? 'error-text' : 'text', value: JSON.stringify(result) } })
        onProgress({ ...trace, calls: [...trace.calls], status: '工具已返回结果' })
      }
      continuation.push({ role: 'tool', content: results })
    }
  } finally {
    lifetime.finish(); onPartial(''); onProgress(undefined)
    if (settlementContextId && !opened) await clearCandidates(command.runId, id, operationId)
  }
}
