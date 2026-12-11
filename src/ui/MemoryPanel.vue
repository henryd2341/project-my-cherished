<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useGameStore } from '../application/store'
import { organizeMemory, applyMemory, type MemoryCandidate } from '../application/memory'
import { captureSave } from '../persistence/saves'
import { stopRequests } from '../ai/requestLifetime'
import { memoryProjection, compressionMessages } from '../domain/memory'
import type { SaveSnapshot } from '../domain/save'
const props = defineProps<{ landscape: boolean; disabled?: boolean }>()
const store = useGameStore(), busy = ref(false), error = ref(''), notice = ref(''), checked = ref(false)
const candidate = shallowRef<MemoryCandidate>(), source = shallowRef<SaveSnapshot>()
const command = () => ({ runId: store.run!.runId, expectedRevision: store.run!.revision, commandId: crypto.randomUUID() })
const allowed = computed(() => store.run?.phase !== 'review' && (!store.draft || (store.draft.mode === 'ai' && store.draft.stage === 'dialogue' && !store.draft.proposal)))
const core = computed(() => source.value && candidate.value ? [...memoryProjection({ ...source.value.run, memory: { ordinaryFactIds: candidate.value.proposal.ordinaryFacts.map(row => row.factId) } }, source.value.history, source.value.facts).core.values()] : [])
async function act(operation: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await operation() } catch (failure) { error.value = failure instanceof Error ? failure.message : '整理未完成，旧记忆保持不变。' }
  finally { busy.value = false }
}
async function generate() {
  candidate.value = undefined; checked.value = false
  await act(async () => {
    await store.refresh(); source.value = await captureSave(store.run!.runId)
    candidate.value = await organizeMemory(command(), () => props.landscape)
  })
}
async function apply() {
  if (!candidate.value || !checked.value) return
  await act(async () => {
    await store.applyCommand(() => applyMemory(command(), candidate.value!, () => props.landscape))
    candidate.value = undefined; notice.value = '上下文整理已保存；正式事实、原文与数值未改动。'
  })
}
onUnmounted(() => { if (busy.value && store.run) stopRequests(store.run.runId, false) })
</script>
<template>
  <details class="memory-panel">
    <summary>整理长期记忆与旧聊天</summary>
    <p>主动调用“结算与记忆整理”模型一次，可能产生 API 费用（最多 256 KiB 输入、4096 输出 tokens）。不会自动重试或在读档后收费重建。正式原文始终保留；结算仍读取完整原文。</p>
    <p>只将已经结束的普通细节移出核心；约定、信息差、事件进展、关系和性格依据仍需保留。最近一轮聊天不压缩。</p>
    <button v-if="busy" @click="stopRequests(store.run!.runId)">停止整理</button>
    <button v-else :disabled="disabled || !landscape || !allowed" @click="generate">调用模型，生成整理预览</button>
    <section v-if="candidate && source" aria-label="记忆整理预览">
      <h3>整理预览 · 尚未应用</h3>
      <p v-if="!candidate.proposal.ordinaryFacts.length">没有事实移出核心。</p>
      <ul><li v-for="row in candidate.proposal.ordinaryFacts" :key="row.factId">
        {{ source.facts.find(fact => fact.id === row.factId)?.text }}<br />移出理由：{{ row.reason }}
        <details><summary>来源与知情</summary><pre>{{ source.facts.find(fact => fact.id === row.factId) }}</pre></details>
      </li></ul>
      <details><summary>整理后保留的核心依据</summary><p v-for="entry in core" :key="entry" class="memory-text">{{ entry }}</p></details>
      <template v-if="candidate.proposal.chatSummary">
        <h4>未结算旧聊天压缩</h4><p class="memory-text">{{ candidate.proposal.chatSummary }}</p>
        <details><summary>核对覆盖的原文与消息 ID</summary><p v-for="message in compressionMessages(source.draft)" :key="message.id" class="memory-text">{{ message.id }} · {{ message.text }}</p></details>
      </template>
      <label class="memory-confirm"><input v-model="checked" type="checkbox" />已核对：没有遗漏仍有效的约定、信息差或人物依据，压缩没有新增经历。</label>
      <button class="primary" :disabled="busy || disabled || !landscape || !checked" @click="apply">应用整理，不改事实</button>
      <button :disabled="busy" @click="candidate = undefined">丢弃整理预览</button>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error">{{ error }}</p>
  </details>
</template>
<style scoped>
.memory-panel{margin:16px 0}.memory-text,pre{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer;padding:8px 0}button{margin:4px 8px 4px 0}
.memory-confirm{display:flex;align-items:flex-start;gap:8px}.memory-confirm input{width:24px;height:24px;flex-shrink:0;margin:0}
</style>
