<script setup lang="ts">
import { computed, type DeepReadonly } from 'vue'
import { maxToolCalls, type ToolTrace } from '../domain/interaction'
const props = defineProps<{ trace: DeepReadonly<ToolTrace> }>()
const counts = computed(() => `工具调用 ${props.trace.calls.length}/${maxToolCalls} · 实际模型请求 ${props.trace.requests} 次`)
</script>
<template>
  <small v-if="!trace.calls.length" class="query-trace">{{ counts }}</small>
  <details v-else class="query-trace">
    <summary>{{ trace.calls.some(call => call.toolName === 'submit_draft') ? '结算工具记录' : '查询记录' }} · {{ counts }}</summary>
    <ol><li v-for="(call, index) in trace.calls" :key="index">
      <strong>请求 {{ call.request }} · {{ call.toolName }}</strong>
      <p v-if="call.stepText">过程说明：{{ call.stepText }}</p>
      <p>调用 ID：{{ call.toolCallId }}</p>
      <details><summary>{{ call.toolName === 'submit_draft' ? '参数与候选结果' : '参数与只读结果' }}</summary><p>参数</p><pre>{{ call.input }}</pre><p>{{ call.toolName === 'submit_draft' ? '候选结果，未经玩家确认不生效' : '只读结果' }}</p><pre>{{ call.result }}</pre></details>
    </li></ol>
  </details>
</template>
<style scoped>
.query-trace{margin:12px 0;font-size:.9rem}.query-trace summary{cursor:pointer;padding:8px 0}.query-trace li{margin:12px 0}.query-trace p{overflow-wrap:anywhere}.query-trace pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto}
</style>
