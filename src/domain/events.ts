import { z } from 'zod'

export const chainDefinitions = {
  windmill: { bond: ['jocelyn'], title: '停在半圈的小风车', nodes: ['event_a1', 'event_a2', 'event_a3'] },
  exchange: { bond: ['hudson', 'berenice'], title: '交换角的规矩', nodes: ['event_b1', 'event_b2', 'event_b3'] },
} as const
export type ChainId = keyof typeof chainDefinitions
export const eventNodeSchema = z.enum([...chainDefinitions.windmill.nodes, ...chainDefinitions.exchange.nodes])
export type EventNodeId = z.infer<typeof eventNodeSchema>
export const eventChoiceSchema = z.enum(['a1_observe', 'a1_listen', 'a1_dismantle', 'a2_private', 'a2_square', 'a2_breach', 'a3_stable', 'a3_intermittent', 'a3_break_promise', 'b1_voluntary', 'b1_conditions', 'b2_observe', 'b2_adjust', 'b2_break_rule', 'b2_hold_hudson', 'b2_both', 'b3_continue', 'b3_adjust', 'b3_stop', 'b3_push_hudson', 'b3_push_berenice', 'b3_push_both', 'exit'])
export type EventChoice = z.infer<typeof eventChoiceSchema>
const ruleSchema = z.enum(['voluntary','explicit_conditions'])
const concernSchema = z.string().min(1).max(1000).nullable()
const concernsSchema = z.object({hudson:concernSchema,berenice:concernSchema}).strict()
const intentionSchema = z.enum(['continue','reconsider','stop']).nullable()
export const eventOutcomeSchema = z.discriminatedUnion('nodeId', [
  z.object({ nodeId: z.literal('event_a1'), mode: z.enum(['continue','exit']), participation: z.enum(['observe','listen','dismantle']).nullable(), damaged: z.boolean(), boundaryResponse: z.string().min(1) }).strict(),
  z.object({ nodeId: z.literal('event_a2'), mode: z.enum(['continue','exit']), location: z.enum(['academy','windmill_square']).nullable(), sharing: z.enum(['private','quiet_public']).nullable(), consent: z.boolean(), boundaryResponse: z.enum(['agreed','breached','polite_exit']) }).strict(),
  z.object({ nodeId: z.literal('event_a3'), mode: z.enum(['complete','exit']), toy: z.enum(['stable','intermittent','unadjusted']), keptPromise: z.boolean().nullable(), consequence: z.enum(['trust','hurt','respectful_exit']) }).strict(),
  z.object({ nodeId:z.literal('event_b1'), mode:z.enum(['continue','exit']), timeBoundary:concernSchema, responsibilities:z.object({daughter:z.string().min(1),hudson:z.string().min(1),berenice:z.string().min(1)}).strict().nullable(), rule:ruleSchema.nullable(), jointConsent:z.boolean() }).strict(),
  z.object({ nodeId:z.literal('event_b2'), mode:z.enum(['continue','exit']), actualRule:ruleSchema.nullable(), ruleChange:z.enum(['unchanged','agreed','unilateral','not_run']), adjustmentConsent:z.boolean().nullable(), respectedTime:z.boolean().nullable(), dissatisfaction:concernsSchema }).strict(),
  z.object({ nodeId:z.literal('event_b3'), mode:z.enum(['complete','exit']), intentions:z.object({hudson:intentionSchema,berenice:intentionSchema}).strict(), unresolved:z.object({hudson:z.string().min(1).max(2000).nullable(),berenice:z.string().min(1).max(2000).nullable()}).strict(), crossedBoundaries:z.object({hudson:z.boolean(),berenice:z.boolean()}).strict() }).strict(),
]).superRefine((outcome, ctx) => {
  let valid: boolean
  if(outcome.nodeId==='event_a1') valid=outcome.mode==='exit' ? outcome.participation===null&&!outcome.damaged : outcome.participation!==null&&outcome.damaged===(outcome.participation==='dismantle')
  else if(outcome.nodeId==='event_a2') valid=outcome.mode==='exit' ? !outcome.consent&&outcome.location===null&&outcome.sharing===null&&outcome.boundaryResponse!=='agreed' : outcome.consent&&outcome.boundaryResponse==='agreed'&&((outcome.location==='academy'&&outcome.sharing==='private')||(outcome.location==='windmill_square'&&outcome.sharing==='quiet_public'))
  else if(outcome.nodeId==='event_a3') valid=outcome.mode==='exit' ? outcome.toy==='unadjusted'&&outcome.keptPromise===null&&outcome.consequence==='respectful_exit' : outcome.keptPromise===true ? outcome.consequence==='trust' : outcome.keptPromise===false&&outcome.consequence==='hurt'
  else if(outcome.nodeId==='event_b1') valid=outcome.mode==='exit'
    ? !outcome.jointConsent && outcome.rule===null && outcome.timeBoundary===null && outcome.responsibilities===null
    : outcome.jointConsent && outcome.rule!==null && outcome.timeBoundary!==null && outcome.responsibilities!==null
  else if(outcome.nodeId==='event_b2') {
    const consentMatches=outcome.ruleChange==='unchanged' ? outcome.adjustmentConsent===null
      : outcome.ruleChange==='agreed' ? outcome.adjustmentConsent===true
      : outcome.ruleChange==='unilateral' && outcome.adjustmentConsent===false
    valid=outcome.mode==='exit'
      ? outcome.actualRule===null && outcome.ruleChange==='not_run' && outcome.adjustmentConsent===null && outcome.respectedTime===null && Object.values(outcome.dissatisfaction).every(v=>v===null)
      : outcome.actualRule!==null && outcome.respectedTime!==null && consentMatches
        && (outcome.dissatisfaction.hudson!==null)===!outcome.respectedTime
        && (outcome.dissatisfaction.berenice!==null)===(outcome.ruleChange==='unilateral')
  } else valid=outcome.mode==='exit'
    ? Object.values(outcome.intentions).every(v=>v===null) && !Object.values(outcome.crossedBoundaries).some(Boolean)
    : Object.values(outcome.intentions).every(v=>v!==null) && (['hudson','berenice'] as const).every(id=>!outcome.crossedBoundaries[id]||(outcome.unresolved[id]!==null&&outcome.intentions[id]==='stop'))
  if(!valid)ctx.addIssue({code:'custom',message:'节点结果的参与、同意或守约状态不一致'})
})
export type EventOutcome = z.infer<typeof eventOutcomeSchema>
export const eventReceiptSchema = z.object({ nodeId: eventNodeSchema, monthIndex: z.number().int().min(0).max(5), recordId: z.uuid(), outcome: eventOutcomeSchema }).strict()
export const createChainSchema = (id: ChainId) => z.object({ status: z.enum(['available','active','exited','completed']), submitted: z.array(eventReceiptSchema).max(chainDefinitions[id].nodes.length) }).strict().superRefine((chain, ctx) => {
  const bad = () => ctx.addIssue({ code:'custom', message:'事件链顺序、月份或状态不一致' })
  chain.submitted.forEach((row,i) => { const previous=chain.submitted[i-1];if(row.nodeId!==chainDefinitions[id].nodes[i] || row.outcome.nodeId!==row.nodeId || (previous && (row.monthIndex<=previous.monthIndex || previous.outcome.mode!=='continue')))bad() })
  const first=chain.submitted[0]?.outcome,second=chain.submitted[1]?.outcome,third=chain.submitted[2]?.outcome
  if(first?.nodeId==='event_b1'&&second?.nodeId==='event_b2'&&second.mode==='continue'&&((second.actualRule===first.rule)!==(second.ruleChange==='unchanged')))bad()
  if(second?.nodeId==='event_b2'&&third?.nodeId==='event_b3'&&(['hudson','berenice'] as const).some(id=>second.dissatisfaction[id]&&!third.unresolved[id]?.includes(second.dissatisfaction[id])))bad()
  const last=chain.submitted.at(-1)
  if(chain.status!==(last ? last.outcome.mode==='exit'?'exited':last.outcome.mode==='complete'?'completed':'active' : 'available'))bad()
})
export type EventChain = z.infer<ReturnType<typeof createChainSchema>>
export type EventProgress = { monthIndex: number; chains: Record<ChainId, { status: EventChain['status']; submitted: readonly EventChain['submitted'][number][] }> }
export const eventChainId = (node: EventNodeId): ChainId => (chainDefinitions.windmill.nodes as readonly string[]).includes(node) ? 'windmill' : 'exchange'
export function summarySelectionError(activityId: string, choice: { includeInKey?: boolean; includeInFamilyTalk?: boolean }) {
  if (choice.includeInFamilyTalk !== undefined && activityId !== 'talk_parent') return '只有亲子对话可指定亲子核心对话栏。'
  if (choice.includeInKey && choice.includeInFamilyTalk) return '同一总结只选一栏：女儿的重要经历或亲子核心对话。'
  if (choice.includeInKey !== undefined && eventNodeSchema.options.some(id => id === activityId)) return '羁绊节点的总结只收录在对应角色名下。'
}
export function summaryDestinations(activityId: string, includeInKey: boolean, includeInFamilyTalk = false): readonly ('key' | 'familyTalk' | 'jocelyn' | 'hudson' | 'berenice')[] {
  const node = eventNodeSchema.options.find(id => id === activityId)
  if (node) return chainDefinitions[eventChainId(node)].bond
  if (includeInKey) return ['key']
  return activityId === 'talk_parent' && includeInFamilyTalk ? ['familyTalk'] : []
}

export function advanceEventChain(run: EventProgress, outcome: EventOutcome, recordId: string): EventChain {
  const id = eventChainId(outcome.nodeId)
  return createChainSchema(id).parse({ status: outcome.mode === 'exit' ? 'exited' : outcome.mode === 'complete' ? 'completed' : 'active', submitted: [...run.chains[id].submitted, { nodeId: outcome.nodeId, monthIndex: run.monthIndex, recordId, outcome }] })
}
export const eventChangeSchema = z.object({
  target: z.literal('event'), chainId: z.enum(['windmill','exchange']), nodeId: eventNodeSchema, outcome: eventOutcomeSchema,
  relationships: z.array(z.object({ npcId: z.enum(['jocelyn','hudson','berenice']), before: z.number().int().min(0).max(1000), after: z.number().int().min(0).max(1000), delta: z.number().int().min(-5).max(12), baseDelta: z.union([z.literal(-5),z.literal(0),z.literal(5),z.literal(10)]) }).strict()).min(1).max(2),
}).strict().refine(c=>(chainDefinitions[c.chainId].nodes as readonly string[]).includes(c.nodeId)&&c.nodeId===c.outcome.nodeId&&new Set(c.relationships.map(r=>r.npcId)).size===c.relationships.length,'事件链、节点或关系名单不一致')
