import { z } from 'zod'
import { abilities, specialties, jobs, npcNames } from '../content/rules'
import { savedGarmentSchema } from './readGarment'
import { courses, policies } from '../content/courses'
import type { ActivityId, CompleteMessage, SettlementPreview, ToolTrace } from './interaction'
import { createChainSchema } from './events'
import { contextActivationSchema, initialActivation } from './context'
import { memorySchema } from './memory'

const keys = <T extends Record<string, unknown>>(object: T) => Object.keys(object) as [keyof T & string, ...(keyof T & string)[]]
const name = z.string().trim().min(1, '姓名不能为空').max(40, '姓名最多 40 字')
const score = z.number().int().min(0).max(1000)
const percent = z.number().int().min(0).max(100)
export const profileEditSchema = z.object({ parentName: name, daughterName: name, appearance: z.string().max(2000) }).strict()
export const newGameSchema = profileEditSchema.extend({
  parentRole: z.enum(['father', 'mother']), jobId: z.enum(keys(jobs)), familyLife: z.string().max(4000),
}).strict()
export type NewGame = z.infer<typeof newGameSchema>
export const commandSchema = z.object({ runId: z.uuid(), commandId: z.uuid(), expectedRevision: z.number().int().min(0) }).strict()
export type Command = z.infer<typeof commandSchema>
export const policySchema = z.enum(keys(policies))
const slotSchema = z.enum(['rest', ...keys(courses)])
export const scheduleSchema = z.tuple([slotSchema, slotSchema, slotSchema])

export const runSchema = z.object({
  runId: z.uuid(), revision: z.number().int().positive(), rulesetId: z.literal('demo-v1'), contentVersion: z.literal(1),
  savedAt: z.number().int().nonnegative(), profile: newGameSchema.extend({ avatarAssetId: z.string() }),
  narrationPreferences: z.object({ customGuide: z.string().max(4000) }).strict().default({ customGuide: '' }),
  contextActivation: contextActivationSchema.default(initialActivation),
  memory: memorySchema.optional(),
  lastMessageNo: z.number().int().nonnegative().safe().optional(),
  monthIndex: z.number().int().min(0).max(5), phase: z.enum(['month_setup', 'studying', 'free_action', 'review']),
  money: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), actionPoints: z.number().int().min(0).max(6),
  daughter: z.object({
    abilities: z.record(z.enum(keys(abilities)), score), specialties: z.record(z.enum(keys(specialties)), score),
    stress: percent, mood: percent, parentBond: score, rebelliousness: percent, goodness: z.number().int().min(-100).max(100),
    personality: z.string().min(1).max(2000), personalitySourceIds: z.array(z.uuid()),
    parentBondNotes: z.string().default(''), parentBondSourceIds: z.array(z.uuid()).default([]),
  }).strict(),
  relationships: z.record(z.enum(keys(npcNames)), z.object({ affection: score, notes: z.string(), sourceIds: z.array(z.uuid()) }).strict()),
  ownedGarments: z.array(z.string()).min(1), equippedGarmentId: z.string(),
  inventory: z.object({ candy: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), herbal_tea: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().default({ candy: 0, herbal_tea: 0 }),
  pendingInteractionId: z.uuid().nullable().default(null),
  explorationCursor: z.number().int().min(0).max(2).default(0),
  chains: z.object({ windmill: createChainSchema('windmill'), exchange: createChainSchema('exchange').default({ status: 'available', submitted: [] }) }).strict().default({ windmill: { status: 'available', submitted: [] }, exchange: { status: 'available', submitted: [] } }),
  policy: policySchema.nullable().default(null), policyChosen: z.boolean().default(false),
  monthPlan: z.object({ slots: scheduleSchema, totalPaid: z.number().int().min(0).max(300), nextSlotIndex: z.number().int().min(0).max(3), studiedSubjects: z.array(z.enum(keys(courses))) }).strict().nullable().default(null),
  skippedSchool: z.boolean().default(false),
}).strict().refine(run => run.ownedGarments.includes(run.equippedGarmentId), '当前服装必须已经拥有')
  .superRefine((run, ctx) => {
    const plan = run.monthPlan
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (Object.values(run.chains).some(chain => chain.submitted.some(row => row.monthIndex > run.monthIndex))) invalid('事件不能来自未来月份')
    if (run.policyChosen && !run.policy) invalid('已确认方针不能为空')
    if (plan) {
      if (plan.totalPaid !== plan.slots.filter(slot => slot !== 'rest').length * 100) invalid('学费与课程不一致')
      const studied = [...new Set(plan.slots.slice(0, plan.nextSlotIndex).filter(slot => slot !== 'rest'))]
      if (JSON.stringify(studied) !== JSON.stringify(plan.studiedSubjects)) invalid('已学科目与课程游标不一致')
    }
    if (run.phase === 'month_setup' && (plan || run.skippedSchool)) invalid('月初不能含已确认安排')
    if (run.phase !== 'month_setup' && !run.policyChosen) invalid('活动前须确认本月方针')
    if (run.phase === 'studying' && (!plan || plan.nextSlotIndex === 3 || run.skippedSchool)) invalid('学习阶段需要未完成课程')
    if (['free_action', 'review'].includes(run.phase) && !(run.skippedSchool ? !plan : plan?.nextSlotIndex === 3)) invalid('课程尚未完成')
    if (run.phase === 'review' && (run.monthIndex !== 5 || run.pendingInteractionId)) invalid('半年回顾只能在第六月全部结算后进入')
  })
export type RunState = z.infer<typeof runSchema>
type HistoryBase = { runId: string; recordId: string; monthIndex: number; revision?: number; participantIds: string[]; title: string; text: string }
export type HistoryRecord = HistoryBase & ({ kind: 'origin' | 'course' | 'skipped_school' | 'month_end' | 'daily' } | {
  kind: 'interaction'; activityId: ActivityId; playerRole: 'parent' | 'daughter'; locationId: 'home' | 'academy' | 'market' | 'windmill_square' | 'riverbank';
  messages: CompleteMessage[]; settlement: SettlementPreview; summary: string; factIds: string[]; settlementTrace?: ToolTrace;
})
export const acceptedDesignSchema = z.object({ runId: z.uuid(), design: savedGarmentSchema.refine(d=>z.uuid().safeParse(d.id).success,'设计 ID 无效') }).strict()
export type AcceptedDesign = z.infer<typeof acceptedDesignSchema>
export const garmentSchema = z.object({ runId: z.uuid(), garmentId: z.string().min(1), design: savedGarmentSchema, source: z.discriminatedUnion('kind', [z.object({ kind: z.literal('preset'), templateId: z.string().min(1) }).strict(), z.object({ kind: z.literal('custom'), designId: z.uuid(), revision: z.number().int().positive() }).strict()]) }).strict()
export type Garment = z.infer<typeof garmentSchema>
export type Asset = { runId: string; assetId: string; blob: Blob }
