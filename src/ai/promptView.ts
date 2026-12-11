import type { ModelRefs } from '../domain/modelRefs'
import { z } from 'zod'
import { abilities, specialties, npcNames, jobs, adoption, grade, relationshipGrade } from '../content/rules'
import { courses } from '../content/courses'
import { partNames } from '../content/wardrobe/pose'
import type { RunState, Garment, HistoryRecord } from '../domain/state'
import type { Fact } from '../domain/interaction'
import { memoryProjection } from '../domain/memory'

const text = z.string(), score = z.object({ id: text, value: z.number(), grade: text }).strict()
const keys = <T extends Record<string,unknown>>(value:T) => Object.keys(value) as [keyof T & string,...(keyof T & string)[]]
const npc = z.object({ age: z.number(), identity: text, love: z.number(), relationship: text }).strict()
export const promptViewSchema = z.object({
  parent: z.object({ name: text, surname: text.nullable(), gender: text, age: z.number().nullable(), identity: text }).strict(),
  daughter: z.object({ name: text, age: z.number(), identity: text, adoption: text, attachment: z.object({ value: z.number(), grade: text }).strict(), abilities: z.record(z.enum(keys(abilities)),score), specialities: z.record(z.enum(['martial','science','art','etiquette']), z.object({ id: text, items: z.partialRecord(z.enum(keys(specialties)),score) }).strict()), money: z.number(), currentGarment: text, mood: z.number(), stress: z.number(), rebelliousness: z.object({ value: z.number(), grade: text }).strict(), goodness: z.object({ value: z.number(), grade: text }).strict(), personality: text }).strict(),
  npc: z.record(z.enum(keys(npcNames)),npc),
  eventSummary: z.object({ bond: z.object({ jocelyn: z.array(text), hudson: z.array(text), berenice: z.array(text) }).strict(), familyTalk: z.array(text), key: z.array(text) }).strict(),
}).strict()
export type PromptRuntimeView = z.infer<typeof promptViewSchema>
export function projectPrompt(run: RunState, garment: Garment, history: HistoryRecord[], facts: Fact[], refs?: ModelRefs, summaries?: PromptRuntimeView['eventSummary']): PromptRuntimeView {
  if (garment.runId !== run.runId || garment.garmentId !== run.equippedGarmentId || [...history, ...facts].some(row => row.runId !== run.runId)) throw new Error('上下文不能混用其他进度或未穿衣物。')
  const groups = { martial: '武术', science: '理学', art: '艺术', etiquette: '礼仪' }
  const metrics = <T extends Record<string,string>>(names:T, values:Record<string,number>, kind:'ability'|'specialty') => Object.fromEntries(Object.entries(names).map(([id, name]) => [id, { id: name, value: values[id]!, grade: grade(kind, values[id]!) }]))
  return promptViewSchema.parse({
    parent: { name: run.profile.parentName, surname: null, gender: run.profile.parentRole === 'father' ? '男' : '女', age: null, identity: `${run.profile.parentRole === 'father' ? '父亲' : '母亲'}；${jobs[run.profile.jobId].name}` },
    daughter: { name: run.profile.daughterName, age: 10, identity: '皇家学院初级一年级学生', adoption, attachment: { value: run.daughter.parentBond, grade: relationshipGrade(run.daughter.parentBond, true) }, abilities: metrics(abilities, run.daughter.abilities, 'ability'), specialities: Object.fromEntries(Object.entries(groups).map(([key,id]) => [key, { id, items: metrics(Object.fromEntries(Object.entries(specialties).filter(([name]) => courses[name as keyof typeof courses].group === id)), run.daughter.specialties, 'specialty') }])), money: run.money, currentGarment: `${garment.design.name}：${garment.design.description}；部件：${Object.values(partNames).join('、')}`, mood: run.daughter.mood, stress: run.daughter.stress, rebelliousness: { value: run.daughter.rebelliousness, grade: grade('rebelliousness', run.daughter.rebelliousness) }, goodness: { value: run.daughter.goodness, grade: grade('goodness', run.daughter.goodness) }, personality: run.daughter.personality },
    npc: Object.fromEntries(Object.entries(run.relationships).map(([id,relation]) => [id, { age: 10, identity: '皇家学院初级一年级学生', love: relation.affection, relationship: `${relationshipGrade(relation.affection)}${relation.notes ? `；${relation.notes}` : ''}` }])),
    eventSummary: summaries ?? memoryProjection(run, history, facts, undefined, refs).eventSummary,
  })
}
