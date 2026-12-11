import { toolDefinitions } from './toolDefinitions'
import type { ModelMessage, ToolSet } from 'ai'
import world from 'virtual:cherished-world'
import { activationSnapshotSchema, type ActivationCursor, type ActivationSnapshot, type TriggerWindow } from '../domain/context'
import type { CompleteMessage } from '../domain/interaction'
import type { ModelGroup } from './settings'
import type { PromptRuntimeView } from './promptView'
import { compileWorldTemplate, escapePrompt } from './worldTemplate'
import { selectWorld } from './worldActivation'
import { assistantRole, restraint, finalGuides } from '../content/prompts'
import type { ChatCompression } from '../domain/memory'

const templates = new Map(world.map(block => [block.id, compileWorldTemplate(block.template)]))
const tag = (name: string, body: string) => `<${name}>\n${body}\n</${name}>`
export type ContextPlan = { systemPrefix: string; userPrelude: string; chatHistory: ModelMessage[]; userTail: string }
export type ContextInput = {
  contextRequestId: string; group: ModelGroup; cursor: ActivationCursor; snapshot?: ActivationSnapshot
  view: PromptRuntimeView; messages: CompleteMessage[]; customGuide: string; tools?: ToolSet
  task: { activity: string; location: string; participants: string[]; playerRole: string; policy: string; familyLife: string; allowedResults: string[]; details?: Record<string, unknown> }
  nextMessageNo?: number
  messageNo?: (id: string) => number
  coreFacts?: string[]
  marginalMemories?: string[]
  compression?: ChatCompression
}
function resolveWindow(messages: CompleteMessage[], reference?: TriggerWindow) {
  if (reference && [...messages].reverse().find(m => m.role === 'user')?.id !== reference.currentUserMessageId) throw new Error('玩家已开始新一轮，不能续接旧请求。')
  const currentUser = reference ? messages.find(m => m.id === reference.currentUserMessageId && m.role === 'user') : [...messages].reverse().find(m => m.role === 'user')
  const preceding = currentUser ? messages.slice(0, messages.indexOf(currentUser)) : messages.slice(0, 1)
  const previousAssistant = preceding.reverse().find(m => m.role === 'assistant')
  const triggerWindow: TriggerWindow = { ...(currentUser ? { currentUserMessageId: currentUser.id } : {}), ...(previousAssistant ? { previousAssistantMessageId: previousAssistant.id } : {}) }
  if (reference && (triggerWindow.currentUserMessageId !== reference.currentUserMessageId || triggerWindow.previousAssistantMessageId !== reference.previousAssistantMessageId)) throw new Error('原请求触发窗口已失效，不能作为续接请求。')
  return { triggerWindow, currentUser: currentUser?.text, previousAssistant: previousAssistant?.text }
}
export function validateWorldCursor(cursor: ActivationCursor) {
  selectWorld(world, cursor, {})
  for (const [id, expiry] of Object.entries(cursor.blocks)) {
    const block = world.find(block => block.id === id)!
    const triggered = expiry.adhereThrough - block.adhere
    if (triggered < 1 || triggered > cursor.ordinal || triggered !== expiry.cooldownThrough - block.cooldown) throw new Error('激活期限与作者配置不一致。')
  }
}
export function validateActivation(snapshot: ActivationSnapshot, messages: CompleteMessage[]) {
  validateWorldCursor(snapshot.cursorBefore)
  const selected = selectWorld(world, snapshot.cursorBefore, resolveWindow(messages, snapshot.triggerWindow))
  if (snapshot.ordinal !== selected.cursorAfter.ordinal || JSON.stringify(snapshot.selectedBlockIds) !== JSON.stringify(selected.selectedBlockIds) || JSON.stringify(snapshot.cursorAfter) !== JSON.stringify(selected.cursorAfter)) throw new Error('原请求激活快照与当前内容版本不一致。')
}
export async function buildContext(input: ContextInput) {
  const previous = input.snapshot ? activationSnapshotSchema.parse(input.snapshot) : undefined
  if (previous && previous.contextRequestId !== input.contextRequestId) throw new Error('续接请求标识不一致。')
  const window = resolveWindow(input.messages, previous?.triggerWindow)
  const cursorBefore = previous?.cursorBefore ?? input.cursor
  validateWorldCursor(cursorBefore)
  const selected = selectWorld(world, cursorBefore, window)
  const snapshot = activationSnapshotSchema.parse({ contextRequestId: input.contextRequestId, ordinal: selected.cursorAfter.ordinal, triggerWindow: window.triggerWindow, selectedBlockIds: selected.selectedBlockIds, cursorBefore, cursorAfter: selected.cursorAfter, contentVersion: 1 })
  if (previous && JSON.stringify(snapshot) !== JSON.stringify(previous)) throw new Error('原请求激活快照与当前内容版本不一致。')
  const tools = await toolDefinitions(input.tools)
  const renderedWorld = selected.selectedBlockIds.map(id => templates.get(id)!(input.view)).join('\n\n')
  const compression = input.group === 'dialogue' ? input.compression : undefined
  if (compression && compression.messageIds.some((id, index) => id !== input.messages[index]?.id)) throw new Error('压缩摘要的原文已失效。')
  const chat = compression ? input.messages.slice(compression.messageIds.length) : input.messages
  const compressed = compression ? `[未结算聊天压缩；version=${compression.contentRevision}; messages=${compression.messageIds.map(id => input.messageNo?.(id) ?? id).join(',')}] ${compression.text}` : ''
  const plan: ContextPlan = {
    systemPrefix: [tag('assistant_role', assistantRole), tag('tool_definition', escapePrompt(JSON.stringify(tools))), tag('restraint', `${restraint}\n${tag('task_data', escapePrompt(JSON.stringify(input.task)))}`)].join('\n\n'),
    userPrelude: `${tag('user_custom_guide', escapePrompt(input.customGuide))}\n\n${renderedWorld}`,
    chatHistory: chat.map(message => ({ role: message.role, content: (input.group === 'settlement' ? `[messageId=${input.messageNo?.(message.id) ?? message.id}; speakerId=${message.speakerId}]\n` : '') + escapePrompt(message.text) })),
    userTail: `${input.coreFacts?.length ? tag('core_facts', input.coreFacts.map(escapePrompt).join('\n')) + '\n\n' : ''}${tag('marginal_memories', [...(input.marginalMemories ?? []), ...(compressed ? [compressed] : [])].map(escapePrompt).join('\n'))}\n\n${tag('final_guide', finalGuides[input.group])}`,
  }
  return { plan, snapshot, activationTrace: { contextRequestId: snapshot.contextRequestId, ordinal: snapshot.ordinal, triggerWindow: snapshot.triggerWindow, blocks: selected.trace } }
}
export function contextMessages(plan: ContextPlan, continuation: ModelMessage[] = []): ModelMessage[] {
  return [{ role: 'user', content: plan.userPrelude }, ...plan.chatHistory, { role: 'user', content: plan.userTail }, ...continuation]
}
