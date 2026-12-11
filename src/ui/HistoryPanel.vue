<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useGameStore } from '../application/store'
import { readHistory } from '../persistence/repository'
import type { HistoryRecord } from '../domain/state'
import { npcNames } from '../content/rules'
import Transcript from './Transcript.vue'
import SettlementChanges from './SettlementChanges.vue'
import { locations } from '../content/daily'
import { isEventActivity } from '../content/events'
import { isWorkActivity } from '../content/work'
import QueryTrace from './QueryTrace.vue'
import MemoryPanel from './MemoryPanel.vue'
defineProps<{ landscape: boolean }>()
const store = useGameStore(), records = shallowRef<HistoryRecord[]>([]), month = ref('all'), person = ref('all'), error = ref(''), busy = ref(false)
const months = ['1588 年 9 月','1588 年 10 月','1588 年 11 月','1588 年 12 月','1589 年 1 月','1589 年 2 月']
const labels = { origin:'入学典礼',course:'排课',skipped_school:'月初安排',month_end:'月末',daily:'日常' }
function kindName(row: HistoryRecord) {
  if (row.kind !== 'interaction') return labels[row.kind]
  if (isWorkActivity(row.activityId)) return '工作'
  if (isEventActivity(row.activityId)) return '事件'
  if (row.activityId === 'explore_river') return '探索'
  return row.locationId === 'home' ? '家庭交流' : '学院交流'
}
const selectedId = ref('')
const filtered = computed(() => records.value.filter(row => (month.value === 'all' || row.monthIndex === Number(month.value)) && (person.value === 'all' || row.participantIds.includes(person.value))))
const record = computed(() => filtered.value.find(row => row.recordId === selectedId.value) ?? filtered.value[0])
const people = computed(() => {
  const row = record.value
  return row?.participantIds.map(id => (row.kind === 'interaction' && row.messages.find(m => m.speakerId === id)?.speakerName) || ({parent:'家长',daughter:'女儿',...npcNames} as Record<string,string>)[id] || id).join('、')
})
const excerpt = computed(() => {
  const lines = record.value?.kind === 'interaction' ? record.value.messages.filter(m => m.speakerId !== 'narrator') : []
  const start = Math.max(0, Math.floor((lines.length - 2) / 2))
  return lines.slice(start,start + 2)
})
async function load() {
  busy.value = true; error.value = ''
  try { await store.refresh(); if (store.run) records.value = (await readHistory(store.run.runId)).reverse() }
  catch (failure) { error.value = failure instanceof Error ? failure.message : '无法读取经历。' } finally { busy.value = false }
}
onMounted(load)
</script>
<template>
  <div class="history-panel">
    <aside class="record-index" aria-label="经历目录">
      <div class="record-filters"><label>月份<select v-model="month"><option value="all">全部月份</option><option v-for="(label,i) in months" :key="label" :value="String(i)">{{ label }}</option></select></label>
        <label>参与人物<select v-model="person"><option value="all">全部人物</option><option value="parent">家长</option><option value="daughter">女儿</option><option v-for="(name,id) in npcNames" :key="id" :value="id">{{ name }}</option></select></label></div>
      <div class="index-caption"><span>目录 · {{ filtered.length }} 则</span><button :disabled="busy" aria-label="重新读取经历" title="重新读取经历" @click="load">↻</button></div>
      <nav class="record-links" aria-label="选择经历"><button data-sfx="ui-page-turn.wav" v-for="row in filtered" :key="row.recordId" :aria-pressed="row.recordId === record?.recordId" @click="selectedId = row.recordId"><span>{{ row.title }}</span><small>{{ kindName(row) }}</small></button></nav>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
    </aside>
    <article v-if="record" :key="record.recordId" class="record-paper" aria-label="经历正文" tabindex="0">
      <header class="entry-heading"><small>{{ months[record.monthIndex] }}　/　{{ kindName(record) }}</small><span v-if="record.kind === 'interaction'" class="settled-stamp">已结算</span>
        <h3><span class="sr-only">第 {{ record.monthIndex + 1 }} 月 · </span>{{ record.title }}</h3>
        <p><template v-if="record.kind === 'interaction'">{{ locations[record.locationId].name }}　|　</template>{{ people }}<template v-if="record.kind === 'interaction'"> · {{ record.playerRole === 'parent' ? '扮演家长' : '扮演女儿' }}</template></p>
      </header>
      <template v-if="record.kind === 'interaction'">
        <p class="entry-summary">{{ record.summary }}</p>
        <div class="entry-changes"><SettlementChanges :activity-id="record.activityId" :change="record.settlement.change" /><p>消耗 {{ record.settlement.cost.actionPoints }} 行动点、{{ record.settlement.cost.money }} 币。</p></div>
        <div v-if="excerpt.length" class="record-excerpt"><h4>原文摘录</h4><p v-for="line in excerpt" :key="line.id"><strong>{{ line.speakerName }}：</strong>{{ line.text }}</p></div>
        <details class="entry-transcript"><summary>展开完整对话</summary><Transcript :messages="record.messages" /></details>
        <QueryTrace v-if="record.settlementTrace" :trace="record.settlementTrace" />
      </template>
      <template v-else><p v-if="record.kind === 'origin'" class="origin-note">原设初识经过；没有原始逐句对白，零资源与奖励。</p><p class="record-text">{{ record.text }}</p></template>
    </article>
    <div v-else class="record-paper empty-paper" role="status">{{ busy ? '正在读取经历…' : error ? '未能读入经历。' : '该筛选下还没有正式经历。' }}</div>
    <MemoryPanel :landscape="landscape" />
  </div>
</template>
