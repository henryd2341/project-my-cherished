import { activationCursorSchema, type ActivationCursor, type WorldBlock } from '../domain/context'

export function selectWorld(blocks: readonly WorldBlock[], input: ActivationCursor, window: { previousAssistant?: string; currentUser?: string }) {
  const before = activationCursorSchema.parse(input), after = structuredClone(before)
  after.ordinal++
  for (const id of Object.keys(before.blocks)) if (!blocks.some(b => b.id === id && !b.constant)) throw new Error(`未知或常驻块的激活游标：${id}`)
  const trace = blocks.map(block => {
    const cursor = before.blocks[block.id] ?? { adhereThrough: 0, cooldownThrough: 0 }
    const hits = block.keywords.filter(keyword => [window.previousAssistant, window.currentUser].some(text => text?.includes(keyword)))
    const fresh = !block.constant && hits.length > 0 && after.ordinal > cursor.cooldownThrough
    const include = block.constant || fresh || after.ordinal <= cursor.adhereThrough
    if (fresh) after.blocks[block.id] = { adhereThrough: after.ordinal + block.adhere, cooldownThrough: after.ordinal + block.cooldown }
    return { id: block.id, priority: block.priority, sourceOrder: block.sourceOrder, included: include, hits, reason: block.constant ? 'constant' : fresh ? 'freshTrigger' : include ? 'adhere' : hits.length && after.ordinal <= cursor.cooldownThrough ? 'cooldown' : '未命中', before: cursor, after: after.blocks[block.id] ?? cursor }
  }).sort((a,b) => a.priority-b.priority || a.sourceOrder-b.sourceOrder)
  return { selectedBlockIds: trace.filter(row => row.included).map(row => row.id), cursorAfter: activationCursorSchema.parse(after), trace }
}
