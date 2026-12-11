<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { modelGroups, type ModelGroup } from '../ai/settings'
import { resolveModel } from '../ai/settings'
import { loadAiSettings } from '../persistence/ai-settings'
import { estimateInput } from '../ai/tokenMeter'
import { fitContext } from '../application/context'
import { buildContext } from '../ai/contextPlan'
import { contextInput } from '../application/context'
import { captureSave } from '../persistence/saves'

const props = defineProps<{ runId: string }>()
const group = ref<ModelGroup>('dialogue'), text = ref(''), busy = ref(false), error = ref('')
const output = shallowRef<Awaited<ReturnType<typeof buildContext>>>()
const source = ref(''), selectedGroup = ref<ModelGroup>()
const estimate = ref<Awaited<ReturnType<typeof estimateInput>>>()
const reason = { constant: '常驻', freshTrigger: '本轮命中', adhere: '粘滞保留', cooldown: '冷却中', '未命中': '未命中' }
async function preview(continueSequence = false) {
  if (busy.value) return
  busy.value = true; error.value = ''
  try {
    const data = await captureSave(props.runId), input = contextInput(data, group.value, crypto.randomUUID())
    if (continueSequence && output.value && selectedGroup.value === group.value) input.cursor = output.value.snapshot.cursorAfter
    if (text.value) {
      const original = input.messageNo
      const tempId = crypto.randomUUID()
      input.messageNo = id => id === tempId ? input.nextMessageNo! : original!(id)
      input.messages = [...input.messages, { id: tempId, role: 'user', speakerId: input.task.playerRole === 'daughter' ? 'daughter' : 'parent', speakerName: '预览玩家', text: text.value, createdAt: Date.now() }]
    }
    const built = await fitContext(input, { maxInputBytes: 256 * 1024, maxOutputTokens: group.value === 'clothing' ? 16384 : 2048 })
    const { settings } = await loadAiSettings()
    estimate.value = await estimateInput(built.request, settings.enabled ? resolveModel(settings, group.value) : undefined).catch(() => undefined)
    output.value = built; selectedGroup.value = group.value
    source.value = `第 ${data.run.monthIndex + 1} 月 · ${data.draft ? data.draft.activityId : '无未结算互动'} · 已保存叙事轮次 ${data.run.contextActivation.narrative.ordinal} / 服装轮次 ${data.run.contextActivation.clothing.ordinal}`
  } catch (failure) { output.value = undefined; error.value = failure instanceof Error ? failure.message : '上下文无法构建。' }
  finally { busy.value = false }
}
</script>

<template>
  <section aria-label="请求上下文检查" class="context-preview">
    <div class="context-input"><h3>预览输入</h3>
    <label>预览任务<select v-model="group" :disabled="busy"><option v-for="(label, id) in modelGroups" :key="id" :value="id">{{ id === 'settlement' ? '互动结算' : label }}</option></select></label>
    <label>本轮玩家原文<textarea aria-label="本轮玩家原文（仅供预览）" v-model="text" :disabled="busy" rows="4" maxlength="8000" placeholder="留空使用当前互动；例如：想和乔斯琳聊聊"></textarea></label>
    <button :disabled="busy" @click="preview()">从已保存进度预览</button>
    <p class="desk-note">仅在本机预览，不发送模型请求，不写入进度。</p></div>
    <div class="context-result"><h3>预览结果</h3>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <template v-if="output">
      <p role="status"><strong>{{ selectedGroup === 'settlement' ? '互动结算' : modelGroups[selectedGroup!] }}预览第 {{ output.snapshot.ordinal }} 轮，选入 {{ output.snapshot.selectedBlockIds.length }} 块。</strong><small>{{ source }}</small></p>
      <p v-if="estimate">预计输入 {{ estimate.estimated.toLocaleString() }} tokens · <template v-if="estimate.calibrated">基线 {{ estimate.baseline }} × {{ estimate.coefficient.toFixed(3) }}，据 {{ estimate.samples }} 次实报</template><template v-else>本地基线，未校准</template></p>
      <p v-else>本地计数不可用。</p>
      <details><summary>WORLD 选入顺序与原因</summary>
      <ul class="activation-list"><li v-for="block in output.activationTrace.blocks" :key="block.id"><strong>{{ block.included ? '✓' : '—' }} {{ block.id }}</strong><span>优先级 {{ block.priority }} · {{ reason[block.reason as keyof typeof reason] }}<template v-if="block.hits.length"> · 命中「{{ block.hits.join('、') }}」</template><template v-if="block.after.adhereThrough || block.after.cooldownThrough"> · 粘滞至 {{ block.after.adhereThrough }} / 冷却至 {{ block.after.cooldownThrough }}</template></span></li></ul></details>
      <details><summary>systemPrefix · 角色、工具、约束与任务数据</summary><pre>{{ output.plan.systemPrefix }}</pre></details>
      <details><summary>userPrelude · 用户指南与实际 WORLD 正文</summary><pre>{{ output.plan.userPrelude }}</pre></details>
      <details><summary>chatHistory · 保留角色的有效原文</summary><p v-if="!output.plan.chatHistory.length">暂无有效消息</p><pre v-for="(msg,i) in output.plan.chatHistory" :key="i">{{ msg.role }}：{{ msg.content }}</pre></details>
      <details><summary>userTail · 事实依据、边缘记忆与最终指引</summary><pre>{{ output.plan.userTail }}</pre></details>
      <details><summary>activationTrace · 本地诊断数据</summary><pre>{{ JSON.stringify(output.activationTrace, null, 2) }}</pre></details>
    </template>
    <p v-else-if="!error" class="desk-note">选择任务并生成预览，即可查看本轮选入的 WORLD 条目与请求原文。</p>
    <button :disabled="busy || !output || selectedGroup !== group" @click="preview(true)">继续下一预览轮</button></div>
  </section>
</template>

<style scoped>
.context-preview pre { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
.activation-list { list-style: none; padding: 0; }
.activation-list li { padding: .5rem 0; overflow-wrap: anywhere; }
.activation-list span { display: block; }

</style>
