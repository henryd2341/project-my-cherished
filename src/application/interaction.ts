import { z } from 'zod'
import { conversations, conversationSummary, fixedConversation } from '../content/conversations'
import { activities } from '../content/activities'
import { actionOpening } from '../content/actionOpening'
import { fixedWork, isWorkActivity, workActivities } from '../content/work'
import { encounters, explorationMessages, explorationResult } from '../content/exploration'
import { eventGate, eventLocation, eventMessages, eventOpening, eventOptions, eventSummary, isEventActivity } from '../content/events'
import { advanceEventChain, eventChoiceSchema, type EventNodeId, type EventProgress } from '../domain/events'
import { pressureFactor as pressureEfficiency } from '../content/rules'
import { activityIdSchema, aiActivityIdSchema, explorationChoiceSchema, previewSchema, type InteractionDraft, type SettlementPreview, type WorkId } from '../domain/interaction'
import { AppError } from '../domain/errors'
import type { Command, HistoryRecord, RunState } from '../domain/state'
import { commitResult, readFacts, readDraft } from '../persistence/repository'
import { loadAiSettings } from '../persistence/ai-settings'
import { applyAiChange, proposalPreview, clearProposal } from '../domain/proposal'
import type { Fact } from '../domain/facts'
import { requireGameWrite, requireLandscape } from './game'

export function interactionUnavailable(run: Pick<RunState, 'phase' | 'pendingInteractionId' | 'actionPoints'>, landscape: boolean, cost = 1) {
  if (!landscape) return '请转为横屏后开始互动。'
  if (run.phase === 'review') return '半年养成已经结束，现在只能回看。'
  if (run.pendingInteractionId) return '请先继续或放弃当前未结算互动。'
  if (run.phase !== 'free_action') return '请先确认本月方针，并完成排课或选择逃课。'
  if (run.actionPoints < cost) return `可用行动点不足，需要 ${cost} 点。`
  return ''
}
export function workUnavailable(run: Pick<RunState, 'phase' | 'pendingInteractionId' | 'actionPoints'> & { daughter: { specialties: { painting: number } } }, id: WorkId, landscape: boolean) {
  return interactionUnavailable(run, landscape) || (id === 'work_sketch' && run.daughter.specialties.painting < 30 ? `绘画熟练度需要 30，当前 ${run.daughter.specialties.painting}。` : '')
}
export function eventUnavailable(run: EventProgress & Pick<RunState, 'phase' | 'pendingInteractionId' | 'actionPoints'>, id: EventNodeId, landscape: boolean) {
  return interactionUnavailable(run, landscape) || eventGate(run, id)
}
function participants(activity: typeof activities[keyof typeof activities]): InteractionDraft['participantIds'] {
  if ('participantIds' in activity) return [...activity.participantIds]
  return !('target' in activity) ? ['daughter'] : activity.target === 'parent' ? ['parent', 'daughter'] : ['daughter', activity.target]
}
export function assertInteraction(run: RunState | undefined, draft: InteractionDraft | undefined, id: string, landscape: boolean): asserts draft is InteractionDraft {
  requireLandscape(landscape)
  if (!run || run.phase !== 'free_action' || !draft || run.pendingInteractionId !== id || draft.id !== id || draft.runId !== run.runId) throw new AppError('INTERACTION_MISSING', '未结算互动已改变，请重新读取。')
  const activity = activities[draft.activityId]
  if (draft.event && (eventGate(run, draft.event.nodeId) || (draft.event.choice && !eventOptions(run, draft.event.nodeId).some(option => option.id === draft.event!.choice)))) throw new AppError('PREVIEW_INVALID', '事件节点或分支已失效，不能结算。')
  const location = isEventActivity(draft.activityId) ? eventLocation(run, draft.activityId) : activity.locationId
  if (draft.reservation.actionPoints !== (draft.activityId === 'explore_river' ? 2 : 1) || draft.reservation.money !== 0 || draft.locationId !== location || draft.playerRole !== activity.playerRole || JSON.stringify(draft.participantIds) !== JSON.stringify(participants(activity)) || draft.startContext.monthIndex !== run.monthIndex || draft.startContext.policy !== run.policy) throw new AppError('PREVIEW_INVALID', '互动内容与活动约束不一致，不能结算。')
  if (isWorkActivity(draft.activityId) && (draft.startContext.stress !== run.daughter.stress || (draft.activityId === 'work_sketch' && run.daughter.specialties.painting < 30))) throw new AppError('PREVIEW_INVALID', '工作起始状态与当前进度不一致，不能结算。')
  if (draft.exploration && (draft.exploration.cursor !== run.explorationCursor || (draft.exploration.choice && !encounters[draft.exploration.cursor]!.choices.some(c => c.id === draft.exploration!.choice)))) throw new AppError('PREVIEW_INVALID', '探索遭遇或分支已失效，请重新读取。')
}
const active: typeof assertInteraction = assertInteraction
export async function beginInteraction(command: Command, input: unknown, landscape: () => boolean, mode: 'fixed' | 'ai' = 'fixed') {
  requireLandscape(landscape())
  const activityId = activityIdSchema.parse(input), activity = activities[activityId]
  if (mode === 'ai') aiActivityIdSchema.parse(activityId)
  const cost = activityId === 'explore_river' ? 2 : 1
  return commitResult(command, run => {
    requireGameWrite(run, landscape())
    if (run.phase !== 'free_action') throw new AppError('INVALID_PHASE', interactionUnavailable(run, true))
    if (run.actionPoints < cost) throw new AppError('INSUFFICIENT_ACTION_POINTS', interactionUnavailable(run, true, cost))
    if (isWorkActivity(activityId) && workUnavailable(run, activityId, true)) throw new AppError('ACTIVITY_LOCKED', workUnavailable(run, activityId, true))
    if (isEventActivity(activityId) && eventGate(run, activityId)) throw new AppError('ACTIVITY_LOCKED', eventGate(run, activityId))
    const id = crypto.randomUUID()
    const locationId = isEventActivity(activityId) ? eventLocation(run, activityId) : activity.locationId
    const draft: InteractionDraft = {
      id, runId: run.runId, contentRevision: 1, activityId, locationId, playerRole: activity.playerRole,
      participantIds: participants(activity),
      mode, stage: 'dialogue', startContext: { monthIndex: run.monthIndex, stress: run.daughter.stress, policy: run.policy! },
      ...(mode === 'ai' ? { proposal: null, proposalVersion: 0 } : {}),
      context: { entry: structuredClone(run.contextActivation.narrative), requests: [] },
      reservation: { actionPoints: cost, money: 0 }, messages: mode === 'ai'
        ? [{ id: crypto.randomUUID(), role: 'assistant', speakerId: 'narrator', speakerName: '旁白', text: actionOpening(activityId, run.profile, locationId), createdAt: Date.now() }]
        : isEventActivity(activityId) ? eventMessages(eventOpening(run, activityId), run) : activityId === 'explore_river' ? explorationMessages(encounters[run.explorationCursor]!.opening, run) : isWorkActivity(activityId) ? fixedWork(activityId, run) : fixedConversation(activityId, run), preview: null,
      ...(activityId === 'explore_river' ? { exploration: { cursor: run.explorationCursor, choice: null } } : {}),
      ...(isEventActivity(activityId) ? { event: { nodeId: activityId, choice: null } } : {}),
    }
    return { run: { ...run, pendingInteractionId: id }, draft, result: { kind: 'interaction', interactionId: id } }
  })
}
export async function chooseExploration(command: Command, id: string, input: unknown, landscape: () => boolean) {
  requireLandscape(landscape()); z.uuid().parse(id)
  const choice = explorationChoiceSchema.parse(input)
  return commitResult(command, (run, draft) => {
    active(run, draft, id, landscape())
    const exploration = draft.exploration
    if (!exploration || draft.mode !== 'fixed' || draft.stage !== 'dialogue' || exploration.choice) throw new AppError('PREVIEW_INVALID', '固定探索只能选择一个分支；AI 探索请用对话继续。')
    const option = encounters[exploration.cursor]!.choices.find(c => c.id === choice)
    if (!option) throw new AppError('PREVIEW_INVALID', '这个分支不属于当前遭遇。')
    return { run: run!, draft: { ...draft, contentRevision: draft.contentRevision + 1, exploration: { ...exploration, choice }, messages: [...draft.messages, ...explorationMessages(option.lines, run!)] }, result: { kind: 'interaction', interactionId: id } }
  })
}
export async function chooseEvent(command: Command, id: string, input: unknown, landscape: () => boolean) {
  requireLandscape(landscape()); z.uuid().parse(id)
  const choice = eventChoiceSchema.parse(input)
  return commitResult(command, (run, draft) => {
    active(run, draft, id, landscape())
    if (!draft.event || draft.mode !== 'fixed' || draft.stage !== 'dialogue' || draft.event.choice) throw new AppError('PREVIEW_INVALID', '固定节点只能选择一个分支；AI 事件请用对话继续。')
    const option = eventOptions(run!, draft.event.nodeId).find(option => option.id === choice)
    if (!option) throw new AppError('PREVIEW_INVALID', '这个分支不属于当前节点。')
    return { run: run!, draft: { ...draft, contentRevision: draft.contentRevision + 1, event: { ...draft.event, choice }, messages: [...draft.messages, ...eventMessages(option.lines, run!)] }, result: { kind: 'interaction', interactionId: id } }
  })
}
function settlement(run: RunState, draft: InteractionDraft, ids: { id: string; recordId: string; factId: string }, runRevision: number): SettlementPreview {
  let change: SettlementPreview['change'], summary: string
  if (isEventActivity(draft.activityId)) {
    const option = eventOptions(run, draft.activityId).find(option => option.id === draft.event!.choice)
    if (!option) throw new AppError('PREVIEW_INVALID', '请先选择当前节点的一个分支。')
    const relationships = (Object.entries(option.relationshipDeltas) as [keyof RunState['relationships'], -5|0|5|10][]).map(([npcId, baseDelta]) => {
      if (!draft.participantIds.includes(npcId)) throw new AppError('PREVIEW_INVALID', '节点奖励不能修改未参与人物。')
      const before=run.relationships[npcId].affection, amount=baseDelta>0?Math.floor(baseDelta*(draft.startContext.policy==='considerate'?1.2:1)+0.5):baseDelta
      const after=Math.max(0,Math.min(1000,before+amount))
      return { npcId, before, after, delta:after-before, baseDelta }
    })
    change = { target: 'event', chainId: activities[draft.activityId].chainId, nodeId: draft.activityId, outcome: option.outcome, relationships }
    summary = eventSummary(run, option)
  } else if (draft.activityId === 'explore_river') {
    const exploration = draft.exploration!
    if (!exploration.choice) throw new AppError('PREVIEW_INVALID', '请先选择一个分支，或选择直接结束。')
    change = explorationResult(run, exploration.cursor, exploration.choice)
    const encounter = encounters[exploration.cursor]!, choice = encounter.choices.find(c => c.id === exploration.choice)!
    summary = `${run.profile.daughterName}在郊外米莉斯河岸经历了「${encounter.title}」，选择${choice.label.split(' · ')[0]}。实际感知 +${change.perception.delta}、心情 +${change.mood.delta}、善恶 +${change.goodness.delta}、压力 +${change.stress.delta}。`
  } else if (isWorkActivity(draft.activityId)) {
    const work = workActivities[draft.activityId], pressureFactor = pressureEfficiency(draft.startContext.stress)
    const delta = Math.floor(work.basePay * pressureFactor + 0.5), stressAfter = Math.min(100, run.daughter.stress + 5)
    change = { target: 'money', before: run.money, delta, after: run.money + delta, basePay: work.basePay, pressureFactor, stress: { before: run.daughter.stress, delta: stressAfter - run.daughter.stress, after: stressAfter } }
    summary = `${run.profile.daughterName}完成了一次${work.title}，按开始时压力 ${draft.startContext.stress} 结算报酬 ${delta} 币，压力增加 ${change.stress.delta}；没有额外能力、专业、关系或物品奖励。`
  } else {
    const target = conversations[draft.activityId].target
    const before = target === 'parent' ? run.daughter.parentBond : run.relationships[target].affection
    const after = Math.min(1000, before + Math.floor((draft.startContext.policy === 'considerate' ? 1.2 : 1) + 0.5))
    change = { target, before, delta: after - before, after }; summary = conversationSummary(draft)
  }
  return {
    id: ids.id, recordId: ids.recordId, contentRevision: draft.contentRevision, runRevision,
    change, cost: { ...draft.reservation }, summary,
    facts: [{ id: ids.factId, runId: run.runId, text: summary, kind: 'experience', subjectIds: draft.participantIds, sourceRecordId: ids.recordId, sourceMessageIds: draft.messages.map(message => message.id), knownBy: draft.participantIds, disclosures: [] }],
  }
}
export function restoreDraft(run: RunState, draft: InteractionDraft, facts: Fact[] = []): InteractionDraft {
  active(run, draft, draft.id, true)
  if (draft.reservation.actionPoints > run.actionPoints || draft.reservation.money > run.money) throw new AppError('PREVIEW_INVALID', '预占资源不足。')
  const preview = draft.preview
  if (draft.mode === 'ai') {
    if (draft.stage !== 'preview') return clearProposal(draft)
    if (!preview || !draft.proposal) throw new AppError('PREVIEW_INVALID', 'AI 预览缺少完整提议。')
    return { ...draft, preview: proposalPreview(run, draft, draft.proposal, facts, { id: preview.id, recordId: preview.recordId, factIds: preview.facts.map(f => f.id) }, run.revision, draft.proposalVersion!) }
  }
  return { ...draft, preview: preview ? settlement(run, draft, { id: preview.id, recordId: preview.recordId, factId: preview.facts[0]!.id }, run.revision) : null }
}
export async function previewInteraction(command: Command, id: string, landscape: () => boolean) {
  requireLandscape(landscape()); z.uuid().parse(id)
  return commitResult(command, (run, draft) => {
    active(run, draft, id, landscape())
    if (draft.mode !== 'fixed' || draft.stage !== 'dialogue') throw new AppError('PREVIEW_INVALID', '此入口只生成固定互动预览；AI 对话须先结束对话并完成草稿校验。')
    const preview = settlement(run!, draft, { id: crypto.randomUUID(), recordId: crypto.randomUUID(), factId: crypto.randomUUID() }, run!.revision + 1)
    return { run: run!, draft: { ...draft, stage: 'preview', preview }, result: { kind: 'preview', interactionId: id, candidateId: preview.id } }
  })
}
export async function confirmInteraction(command: Command, id: string, candidateId: string, landscape: () => boolean) {
  requireLandscape(landscape()); z.uuid().parse(id); z.uuid().parse(candidateId)
  const ai = (await readDraft(command.runId, id))?.mode === 'ai'
  const [facts, settings] = ai ? await Promise.all([readFacts(command.runId), loadAiSettings()]) : [[], undefined]
  return commitResult(command, (run, draft) => {
    active(run, draft, id, landscape())
    const preview = draft.preview
    if (draft.stage !== 'preview' || !preview || preview.id !== candidateId || preview.runRevision !== run!.revision || preview.contentRevision !== draft.contentRevision || (draft.mode === 'ai' && (draft.proposalSettingsRevision !== settings?.revision || !draft.proposal))) throw new AppError('PREVIEW_INVALID', '预览已失效，请重新读取并核对当前互动。')
    const checked = draft.mode === 'ai' ? proposalPreview(run!, draft, draft.proposal!, facts, { id: preview.id, recordId: preview.recordId, factIds: preview.facts.map(f => f.id) }, preview.runRevision, draft.proposalVersion!) : settlement(run!, draft, { id: preview.id, recordId: preview.recordId, factId: preview.facts[0]!.id }, preview.runRevision)
    if (JSON.stringify(preview) !== JSON.stringify(previewSchema.parse(checked)) || run!.actionPoints < preview.cost.actionPoints || run!.money < preview.cost.money) throw new AppError('PREVIEW_INVALID', '预览与当前规则或资源不一致，不能提交。')
    let next: RunState = { ...run!, actionPoints: run!.actionPoints - preview.cost.actionPoints, pendingInteractionId: null }
    const change = preview.change
    if (change.target === 'ai') {
      next = applyAiChange(next, change, preview.recordId)
      if (draft.exploration) next.explorationCursor = (draft.exploration.cursor + 1) % encounters.length
    }
    else if (change.target === 'event') {
      next.chains = { ...run!.chains, [change.chainId]: advanceEventChain(run!, change.outcome, preview.recordId) }
      next.relationships = { ...run!.relationships }
      for (const relation of change.relationships) next.relationships[relation.npcId] = { affection: relation.after, notes: preview.summary, sourceIds: [...run!.relationships[relation.npcId].sourceIds, preview.recordId] }
    } else if (change.target === 'exploration') { next.explorationCursor = change.cursorAfter; next.daughter = { ...run!.daughter, abilities: { ...run!.daughter.abilities, perception: change.perception.after }, mood: change.mood.after, goodness: change.goodness.after, stress: change.stress.after } }
    else if (change.target === 'money') { next.money = change.after; next.daughter = { ...run!.daughter, stress: change.stress.after } }
    else if (change.target === 'parent') next.daughter = { ...run!.daughter, parentBond: change.after, parentBondNotes: preview.summary, parentBondSourceIds: [...run!.daughter.parentBondSourceIds, preview.recordId] }
    else next.relationships = { ...run!.relationships, [change.target]: { affection: change.after, notes: preview.summary, sourceIds: [...run!.relationships[change.target].sourceIds, preview.recordId] } }
    const record: HistoryRecord = {
      runId: run!.runId, recordId: preview.recordId, revision: run!.revision + 1, monthIndex: run!.monthIndex, kind: 'interaction',
      title: draft.mode === 'fixed' && draft.exploration ? `河岸探索 · ${encounters[draft.exploration.cursor]!.title}` : activities[draft.activityId].title, text: draft.messages.map(message => `${message.speakerName}：${message.text}`).join('\n'),
      activityId: draft.activityId, participantIds: draft.participantIds, playerRole: draft.playerRole, locationId: draft.locationId,
      messages: draft.messages, settlement: preview, summary: preview.summary, factIds: preview.facts.map(fact => fact.id),
      ...(draft.settlementTrace ? { settlementTrace: draft.settlementTrace } : {}),
    }
    return { run: next, deleteDraftId: id, history: [record], facts: preview.facts, result: { kind: 'record', recordId: record.recordId } }
  })
}
export async function abandonInteraction(command: Command, id: string, landscape: () => boolean) {
  requireLandscape(landscape()); z.uuid().parse(id)
  return commitResult(command, (run, draft) => {
    active(run, draft, id, landscape())
    return { run: { ...run!, pendingInteractionId: null, contextActivation: { ...run!.contextActivation, narrative: draft.context?.entry ?? run!.contextActivation.narrative } }, deleteDraftId: id, revokeDraftId: id, result: { kind: 'abandoned', interactionId: id } }
  })
}
