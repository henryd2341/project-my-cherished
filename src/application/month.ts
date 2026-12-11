import { courses, pressureFeedback } from '../content/courses'
import { abilities, jobs, livingCost, monthlyActionPoints, specialties, pressureFactor } from '../content/rules'
import { AppError } from '../domain/errors'
import { policySchema, scheduleSchema, type Command, type HistoryRecord, type RunState } from '../domain/state'
import { commit } from '../persistence/repository'
import { requireGameWrite, requireLandscape } from './game'

function setup(run: RunState) {
  if (run.phase !== 'month_setup') throw new AppError('INVALID_PHASE', '本月安排已确认，不能重新安排或逃课。')
  if (!run.policyChosen) throw new AppError('POLICY_REQUIRED', '请先明确确认本月教育方针。')
}
function record(run: RunState, kind: Exclude<HistoryRecord['kind'], 'interaction'>, title: string, text: string): HistoryRecord {
  return { runId: run.runId, recordId: crypto.randomUUID(), monthIndex: run.monthIndex, revision: run.revision + 1, participantIds: ['daughter'], kind, title, text }
}
const clamp = (value: number, maximum: number) => Math.max(0, Math.min(maximum, value))

export async function choosePolicy(command: Command, input: unknown, landscape: () => boolean) {
  requireLandscape(landscape())
  const policy = policySchema.parse(input)
  return commit(command, run => {
    requireGameWrite(run, landscape())
    if (run.phase !== 'month_setup' || run.policyChosen) throw new AppError('INVALID_PHASE', '本月方针已经确认，须到下月初才能更换。')
    return { run: { ...run, policy, policyChosen: true } }
  })
}
export async function confirmSchedule(command: Command, input: unknown, landscape: () => boolean) {
  requireLandscape(landscape())
  const slots = scheduleSchema.parse(input), totalPaid = slots.filter(slot => slot !== 'rest').length * 100
  return commit(command, run => {
    requireGameWrite(run, landscape()); setup(run)
    if (run.money < totalPaid) throw new AppError('INSUFFICIENT_FUNDS', `金币不足，需要 ${totalPaid} 币；可改为休息。`)
    return { run: { ...run, money: run.money - totalPaid, phase: 'studying', monthPlan: { slots, totalPaid, nextSlotIndex: 0, studiedSubjects: [] } } }
  })
}
export async function resolveCourse(command: Command, expectedSlot: number, landscape: () => boolean) {
  requireLandscape(landscape())
  return commit(command, run => {
    requireGameWrite(run, landscape())
    const plan = run.monthPlan
    if (run.phase !== 'studying' || !plan || plan.nextSlotIndex !== expectedSlot) throw new AppError('INVALID_PHASE', '课程位置已经改变，请重新读取后继续下一位。')
    const slot = plan.slots[plan.nextSlotIndex]!, before = run.daughter
    const daughter = { ...before, abilities: { ...before.abilities }, specialties: { ...before.specialties } }
    let text: string
    const studiedSubjects = [...plan.studiedSubjects]
    if (slot === 'rest') {
      daughter.stress = clamp(before.stress - 10, 100); daughter.mood = clamp(before.mood + 5, 100)
      text = `这一个课程位没有安排上课。${run.profile.daughterName}把手头的事情放下，给自己留了一段不必赶进度的时间，慢慢松弛下来。排课休息不受高压力折减，也不计入已学科目。压力 ${daughter.stress - before.stress}，心情 +${daughter.mood - before.mood}。`
    } else {
      const course = courses[slot], factor = pressureFactor(before.stress)
      const main = 2 + (run.policy === 'independent' ? 1 : 0)
      const specialty = 10 + (run.policy === 'curious' && !studiedSubjects.includes(slot) ? 5 : 0)
      daughter.abilities[course.main] = clamp(before.abilities[course.main] + Math.floor(main * factor + 0.5), 1000)
      daughter.abilities[course.secondary] = clamp(before.abilities[course.secondary] + Math.floor(factor + 0.5), 1000)
      daughter.specialties[slot] = clamp(before.specialties[slot] + Math.floor(specialty * factor + 0.5), 1000)
      daughter.stress = clamp(before.stress + 5, 100)
      if (!studiedSubjects.includes(slot)) studiedSubjects.push(slot)
      text = `${run.profile.daughterName}完成了${specialties[slot]}基础课。${course.text}\n${pressureFeedback(before.stress)}起始压力 ${before.stress}。\n${abilities[course.main]} +${daughter.abilities[course.main] - before.abilities[course.main]}，${abilities[course.secondary]} +${daughter.abilities[course.secondary] - before.abilities[course.secondary]}，${specialties[slot]} +${daughter.specialties[slot] - before.specialties[slot]}，压力 +${daughter.stress - before.stress}。`
    }
    const nextSlotIndex = plan.nextSlotIndex + 1
    return {
      run: { ...run, daughter, monthPlan: { ...plan, nextSlotIndex, studiedSubjects }, phase: nextSlotIndex === 3 ? 'free_action' : 'studying' },
      history: [record(run, 'course', `第 ${nextSlotIndex} 位 · ${slot === 'rest' ? '排课休息' : specialties[slot]}`, text)],
    }
  })
}
export async function skipSchool(command: Command, landscape: () => boolean) {
  requireLandscape(landscape())
  return commit(command, run => {
    requireGameWrite(run, landscape()); setup(run)
    const daughter = { ...run.daughter, rebelliousness: clamp(run.daughter.rebelliousness + 5, 100), stress: clamp(run.daughter.stress - 15, 100) }
    return {
      run: { ...run, daughter, skippedSchool: true, phase: 'free_action' },
      history: [record(run, 'skipped_school', '本月逃课', `${run.profile.daughterName}这个月没有去上课。没有缴纳学费，也没有获得课程或排课休息收益。叛逆 +${daughter.rebelliousness - run.daughter.rebelliousness}，压力 ${daughter.stress - run.daughter.stress}；其余指标与行动点不变。`)],
    }
  })
}
export async function endMonth(command: Command, landscape: () => boolean) {
  requireLandscape(landscape())
  return commit(command, run => {
    requireGameWrite(run, landscape())
    if (run.phase !== 'free_action') throw new AppError('INVALID_PHASE', '请先完成本月安排。')
    const final = run.monthIndex === 5
    const history = [record(run, 'month_end', final ? '半年养成结束' : '本月结束', `本月结束，放弃剩余 ${run.actionPoints} 行动点。${final ? '进入半年回顾，停止推进；未完成的经历保留原状。' : `下月收入 ${jobs[run.profile.jobId].income} 币，生活费 ${livingCost} 币，行动点重置为 ${monthlyActionPoints}。`}`)]
    return {
      run: final ? { ...run, phase: 'review', actionPoints: 0 } : { ...run, monthIndex: run.monthIndex + 1, phase: 'month_setup', money: run.money + jobs[run.profile.jobId].income - livingCost, actionPoints: monthlyActionPoints, policyChosen: false, monthPlan: null, skippedSchool: false },
      history,
    }
  })
}
