import { modelRefs, RefError } from '../domain/modelRefs'
import { tool } from 'ai'
import { AppError } from '../domain/errors'
import { applyProposal, clearProposal, proposalPreview, ProposalError, submitSchema } from '../domain/proposal'
import type { Command } from '../domain/state'
import type { ToolTrace } from '../domain/interaction'
import { captureSave } from '../persistence/saves'
import { commitResult } from '../persistence/repository'
import { assertInteraction } from './interaction'
import { requireLandscape } from './game'
import { stopRequests } from '../ai/requestLifetime'

export const submitTool = tool({ description: '提交本次完整候选，参数 {patches:[...]}，最多64操作/64KiB。每次从空提议 {deltas:{abilities:{},specialities:{},state:{},relationships:{}},facts:[],relationshipNotes:[],summary:""} 开始，遗漏不继承。add 创建不存在的授权叶项或向 facts/relationshipNotes 的 /- 追加；replace 只编辑 summary 或已有文本叶；test 比较已有值。不能替换数字/容器、remove/move/copy；所有增量须 {delta:整数,sourceMessageIds:[本次原文消息的整数短号]}。用 query_data 发现权限和 Schema。成功只保存未确认候选，不改变游戏状态；修正须重提交全部拟保留项目，成功后正常结束等待玩家确认。', inputSchema: submitSchema })
export async function submitCandidate(command: Command, id: string, input: unknown, contextId: string, operationId: string, settingsRevision: number, landscape: () => boolean, signal: AbortSignal, assertCurrent: () => void) {
  const data = await captureSave(command.runId)
  assertCurrent(); requireLandscape(landscape())
  if (data.run.revision !== command.expectedRevision || data.draft?.id !== id || data.draft.mode !== 'ai' || data.draft.stage !== 'dialogue') throw new AppError('STALE_REVISION', '结算对应的互动已改变。')
  try {
    const refs = modelRefs(data.history, data.draft)
    const proposal = applyProposal(input, data.draft, data.facts, refs), version = (data.draft.proposalVersion ?? 0) + 1
    const preview = proposalPreview(data.run, data.draft, proposal, data.facts, { id: crypto.randomUUID(), recordId: crypto.randomUUID(), factIds: proposal.facts.map(() => crypto.randomUUID()) }, data.run.revision + 1, version)
    const corrections = preview.change.target === 'ai' ? [...preview.change.values.filter(v => v.proposed !== v.delta), ...(preview.change.jobPay ? [preview.change.jobPay] : [])] : []
    const result = { ok: true, candidateId: preview.id, proposalVersion: version, preview: refs.preview(preview), corrections: refs.convert(corrections) } as Record<string, unknown>
    const outcome = await commitResult(command, (run, draft) => {
      assertCurrent(); assertInteraction(run, draft, id, landscape())
      if (draft.mode !== 'ai' || draft.stage !== 'dialogue' || draft.contentRevision !== data.draft!.contentRevision || draft.context?.requests.at(-1)?.activation.contextRequestId !== contextId) throw new AppError('STALE_REVISION', '结算对应的逻辑请求已改变。')
      return { run: run!, draft: { ...draft, proposal, proposalVersion: version, preview, proposalContextId: contextId, proposalOperationId: operationId, proposalSettingsRevision: settingsRevision }, result: { kind: 'preview', interactionId: id, candidateId: preview.id } }
    }, false, signal)
    return { run: outcome.run, result }
  } catch (error) { if (error instanceof RefError) return { run: data.run, result: new ProposalError('INVALID_PROPOSAL', error.message).result() as Record<string, unknown> }
    if (error instanceof ProposalError) return { run: data.run, result: error.result() as Record<string, unknown> }; throw error }
}
export async function openCandidate(command: Command, id: string, contextId: string, trace: ToolTrace, landscape: () => boolean, signal: AbortSignal, assertCurrent: () => void) {
  return commitResult(command, (run, draft) => {
    assertCurrent(); assertInteraction(run, draft, id, landscape())
    if (draft.mode !== 'ai' || draft.stage !== 'dialogue' || !draft.proposal || !draft.preview || draft.proposalContextId !== contextId || draft.preview.runRevision !== run!.revision) throw new AppError('PREVIEW_INVALID', '本次没有可开放的有效结算候选。')
    return { run: run!, draft: { ...draft, stage: 'preview', settlementTrace: trace, preview: { ...draft.preview, runRevision: run!.revision + 1 } }, result: { kind: 'preview', interactionId: id, candidateId: draft.preview.id } }
  }, false, signal)
}
export async function returnToDialogue(command: Command, id: string, landscape: () => boolean) {
  requireLandscape(landscape()); stopRequests(command.runId)
  return commitResult(command, (run, draft) => {
    assertInteraction(run, draft, id, landscape())
    if (draft.mode !== 'ai') throw new AppError('PREVIEW_INVALID', '只有 AI 对话可返聊澄清。')
    return { run: run!, draft: clearProposal(draft), revokeProposal: true, result: { kind: 'interaction', interactionId: id } }
  })
}
