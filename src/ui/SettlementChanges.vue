<script setup lang="ts">
import type { SettlementPreview } from '../domain/interaction'
import { computed, type DeepReadonly } from 'vue'
import { summaryDestinations } from '../domain/events'
import { npcNames } from '../content/rules'
import { exchangeOutcomeText } from '../content/bookExchange'
const props = defineProps<{ activityId: string; change: DeepReadonly<SettlementPreview['change']> }>()
const destinations = computed(() => {
  const choice = props.change.target === 'ai' ? props.change : undefined
  return summaryDestinations(props.activityId, choice?.includeInKey === true, choice?.includeInFamilyTalk)
    .map(id => id === 'key' ? '女儿的重要经历' : id === 'familyTalk' ? '亲子核心对话' : npcNames[id] + '的羁绊经历')
})
</script>
<template>
  <p v-if="destinations.length">总结收录：{{ destinations.join('、') }}。</p>
  <p v-else-if="change.target === 'ai'">本次总结不列为重要经历。</p>
  <template v-if="change.target === 'ai'">
    <section v-if="change.eventOutcome" aria-label="当前节点结果">
      <p>节点结果：{{ change.eventOutcome.outcome.mode === 'exit' ? '退出本链，普通交流保留' : change.eventOutcome.outcome.mode === 'complete' ? '阶段结束' : '继续，后续节点最早下月开放' }}。</p>
      <template v-if="change.eventOutcome.outcome.nodeId === 'event_a1'">
        <p>参与：{{ change.eventOutcome.outcome.participation === null ? '未参与' : {observe:'按说明观察',listen:'倾听陪伴',dismantle:'擅自拆动'}[change.eventOutcome.outcome.participation] }}；额外损伤：{{ change.eventOutcome.outcome.damaged ? '有' : '无' }}。</p>
        <p>乔斯琳的边界回应：{{ change.eventOutcome.outcome.boundaryResponse }}</p>
      </template>
      <p v-else-if="change.eventOutcome.outcome.nodeId === 'event_a2'">约定：{{ change.eventOutcome.outcome.location === null ? '未达成' : change.eventOutcome.outcome.location === 'academy' ? '学院安静角落，只给两人看' : '风车广场安静位置，不招呼围观' }}；同意：{{ change.eventOutcome.outcome.consent ? '已明确同意' : '未同意' }}；边界：{{ {agreed:'共同约定',breached:'坚持越界而退出',polite_exit:'礼貌退出'}[change.eventOutcome.outcome.boundaryResponse] }}。</p>
      <p v-else-if="change.eventOutcome.outcome.nodeId === 'event_a3'">玩具：{{ {stable:'缓慢稳定',intermittent:'保留偶尔停顿',unadjusted:'本次未完成调整'}[change.eventOutcome.outcome.toy] }}；约定：{{ change.eventOutcome.outcome.keptPromise === null ? '礼貌退出' : change.eventOutcome.outcome.keptPromise ? '兑现' : '违背' }}；后果：{{ {trust:'守约留下信任依据',hurt:'违约留下受挫',respectful_exit:'尊重地退出'}[change.eventOutcome.outcome.consequence] }}。小风车仍归乔斯琳，不自动增加好感。</p>
      <p v-else>{{ exchangeOutcomeText(change.eventOutcome.outcome) }}</p>
    </section>
    <template v-if="change.jobPay">
      <p>金币：{{ change.jobPay.before }} → {{ change.jobPay.after }}（工资 +{{ change.jobPay.delta }}）</p>
      <p>报酬提议 {{ change.jobPay.proposed }} → 限幅 {{ change.jobPay.limited }}，乘起始压力系数 {{ change.jobPay.pressureFactor }}，四舍五入为 {{ change.jobPay.delta }} 币。</p>
      <p>工作压力固定 +5<span v-if="change.jobPay.stress.proposed !== undefined">（覆盖提议 {{ change.jobPay.stress.proposed }}）</span>：{{ change.jobPay.stress.before }} → {{ change.jobPay.stress.after }}（实际 +{{ change.jobPay.stress.delta }}）。</p>
    </template>
    <p v-for="row in change.values" :key="row.group + row.key">{{ row.label }}：{{ row.before }} → {{ row.after }}（实际 {{ row.delta >= 0 ? '+' : '' }}{{ row.delta }}；提议 {{ row.proposed }} → 限幅 {{ row.limited }} → 方针 {{ row.adjusted }}）</p>
    <div v-if="change.personality"><p>性格更新前：{{ change.personality.before }}</p><p>性格提议：{{ change.personality.after }}</p></div>
    <p v-for="note in change.relationshipNotes" :key="note.target">{{ note.target === 'parent' ? '亲子关系' : npcNames[note.target] }}：{{ note.text }}</p>
  </template>
  <template v-else-if="change.target === 'event'">
    <p v-for="relation in change.relationships" :key="relation.npcId">{{ npcNames[relation.npcId] }}好感：{{ relation.before }} → {{ relation.after }}（实际 {{ relation.delta >= 0 ? '+' : '' }}{{ relation.delta }}；基础 {{ relation.baseDelta >= 0 ? '+' : '' }}{{ relation.baseDelta }}）</p>
    <p>节点结果：{{ change.outcome.mode === 'exit' ? '退出本链，普通交流保留' : change.outcome.mode === 'complete' ? '阶段结束' : '继续，后续节点最早下月开放' }}。</p>
    <p v-if="change.outcome.nodeId === 'event_a2' && change.outcome.consent">双方同意：{{ change.outcome.location === 'academy' ? '学院安静角落，只给两人看' : '河畔风车广场安静位置，不招呼围观' }}。</p>
    <p v-if="change.outcome.nodeId === 'event_a3'">玩具：{{ {stable:'缓慢稳定',intermittent:'保留偶尔停顿',unadjusted:'本次未完成调整'}[change.outcome.toy] }}；约定：{{ change.outcome.keptPromise === null ? '礼貌退出' : change.outcome.keptPromise ? '兑现' : '违背' }}。</p>
  </template>
  <template v-else-if="change.target === 'money'">
    <p>金币：{{ change.before }} → {{ change.after }}（工资 +{{ change.delta }}）</p>
    <p>基础报酬 {{ change.basePay }} × 起始压力系数 {{ change.pressureFactor }}，四舍五入为 {{ change.delta }} 币。</p>
    <p>压力：{{ change.stress.before }} → {{ change.stress.after }}（实际 +{{ change.stress.delta }}）</p>
  </template>
  <template v-else-if="change.target === 'exploration'">
    <p v-for="(label,key) in {perception:'感知',mood:'心情',goodness:'善恶',stress:'压力'}" :key="key">{{ label }}：{{ change[key].before }} → {{ change[key].after }}（实际 +{{ change[key].delta }}）</p>
  </template>
  <p v-else>{{ change.target === 'parent' ? '亲子感情' : npcNames[change.target] + '好感' }}：{{ change.before }} → {{ change.after }}（实际 +{{ change.delta }}）</p>
</template>
