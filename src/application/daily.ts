import { z } from 'zod'
import { dailyActivities, items } from '../content/daily'
import { abilities } from '../content/rules'
import { AppError } from '../domain/errors'
import type { Command, HistoryRecord, RunState } from '../domain/state'
import { commitResult } from '../persistence/repository'
import { gameWriteError, requireLandscape } from './game'

const itemId = z.enum(['candy', 'herbal_tea'])
const actionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('activity'), id: z.enum(['rest', 'study', 'exercise', 'observe']) }).strict(),
  z.object({ kind: z.literal('buy'), id: itemId }).strict(),
  z.object({ kind: z.literal('use'), id: itemId }).strict(),
])
export type DailyAction = z.infer<typeof actionSchema>
type DailyState = Pick<RunState, 'phase' | 'pendingInteractionId' | 'actionPoints' | 'money' | 'inventory'>
export function dailyUnavailable(run: DailyState | null | undefined, action: DailyAction, landscape: boolean): AppError | null {
  const blocked = gameWriteError(run, landscape)
  if (blocked) return blocked
  if (run!.phase !== 'free_action') return new AppError('INVALID_PHASE', '请先完成本月安排，再进行日常活动或购买使用物品。')
  if (action.kind === 'activity' && run!.actionPoints < 1) return new AppError('INSUFFICIENT_ACTION_POINTS', '行动点不足，需要 1 点。')
  if (action.kind === 'buy' && run!.money < items[action.id].price) return new AppError('INSUFFICIENT_FUNDS', `金币不足，需要 ${items[action.id].price} 币。`)
  if (action.kind === 'use' && run!.inventory[action.id] < 1) return new AppError('ITEM_MISSING', `背包中没有${items[action.id].name}。`)
  return null
}
const change = (label: string, before: number, after: number) => `${label} ${before} → ${after}（${after >= before ? '+' : ''}${after - before}）`

export async function performDaily(command: Command, input: unknown, landscape: () => boolean) {
  requireLandscape(landscape())
  const action = actionSchema.parse(input)
  return commitResult(command, current => {
    const blocked = dailyUnavailable(current, action, landscape())
    if (blocked) throw blocked
    const run = current!, daughter = { ...run.daughter, abilities: { ...run.daughter.abilities } }, inventory = { ...run.inventory }
    let money = run.money, actionPoints = run.actionPoints, title: string, text: string
    if (action.kind === 'activity') {
      const activity = dailyActivities[action.id]
      title = activity.name; actionPoints--
      if (action.id === 'rest') {
        daughter.stress = Math.max(0, daughter.stress - 15); daughter.mood = Math.min(100, daughter.mood + 10)
        text = `${change('压力', run.daughter.stress, daughter.stress)}；${change('心情', run.daughter.mood, daughter.mood)}。自由休息不占课程位。`
      } else {
        const key = dailyActivities[action.id].ability
        daughter.abilities[key] = Math.min(1000, daughter.abilities[key] + 1)
        text = `${change(abilities[key], run.daughter.abilities[key], daughter.abilities[key])}；其他指标不变。`
      }
      text = `${run.profile.daughterName}${activity.text}\n${text}\n${change('行动点', run.actionPoints, actionPoints)}；金币不变。`
    } else {
      const item = items[action.id]
      if (action.kind === 'buy') {
        title = `购买${item.name}`; money -= item.price; inventory[action.id]++
        text = `在米莉斯大集市买了一件${item.name}，收进背包；尚未使用。\n${change('金币', run.money, money)}。`
      } else {
        title = `使用${item.name}`; inventory[action.id]--
        if (action.id === 'candy') daughter.mood = Math.min(100, daughter.mood + 5)
        else daughter.stress = Math.max(0, daughter.stress - 10)
        text = `${run.profile.daughterName}${item.text}\n${action.id === 'candy' ? change('心情', run.daughter.mood, daughter.mood) : change('压力', run.daughter.stress, daughter.stress)}；金币不变。`
      }
      text += `\n${change(`${item.name}数量`, run.inventory[action.id], inventory[action.id])}；行动点不变。`
    }
    const record: HistoryRecord = { runId: run.runId, recordId: crypto.randomUUID(), monthIndex: run.monthIndex, revision: run.revision + 1, kind: 'daily', participantIds: ['daughter'], title, text }
    return { run: { ...run, daughter, inventory, money, actionPoints }, history: [record], result: { kind: 'daily', recordId: record.recordId, feedback: text } }
  })
}
