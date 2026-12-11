<script setup lang="ts">
import RequestUsage from './RequestUsage.vue'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { clearApiKeys, loadAiSettings, saveAiSettings, type SettingsRecord } from '../persistence/ai-settings'
import { defaultAiSettings, emptyModel, modelGroups, protocols, resolveModel, servicePresets, type AiSettings, type ModelGroup } from '../ai/settings'
import { AppError } from '../domain/errors'
import { stopRequests } from '../ai/requestLifetime'

const form = ref<AiSettings>(defaultAiSettings())
const revision = ref(0)
const group = ref<ModelGroup>('dialogue')
const busy = ref(false)
const ready = ref(false)
const consent = ref(false), probeOpen = ref(false)
const status = ref('')
const error = ref('')
const output = ref('')
const usage = ref('')
const request = shallowRef<AbortController>()
const mode = computed(() => group.value === 'dialogue' ? 'custom' : form.value[group.value].mode)
const selected = computed(() => {
  if (group.value === 'dialogue') return form.value.dialogue
  const selectedGroup = form.value[group.value]
  return selectedGroup.mode === 'custom' ? selectedGroup.config : form.value.dialogue
})
const target = computed(() => { try { return resolveModel(form.value, group.value) } catch { return null } })
watch([form, group], () => { consent.value = false }, { deep: true })

function adopt(record: SettingsRecord) {
  revision.value = record.revision
  form.value = record.settings
  form.value.dialogue ??= emptyModel()
}
function describeFailure(value: unknown) {
  return value instanceof AppError ? `${value.code}：${value.message}` : '无法完成操作，请重新读取设置后重试。'
}
async function run(operation: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''; status.value = ''
  try { await operation() } catch (failure) { error.value = describeFailure(failure) } finally { busy.value = false }
}
async function load(announce = true) {
  await run(async () => { adopt(await loadAiSettings()); ready.value = true; if (announce) status.value = '已读取本机模型设置。' })
}
function changeMode(event: Event) {
  if (group.value === 'dialogue') return
  form.value[group.value] = (event.target as HTMLSelectElement).value === 'inherit' ? { mode: 'inherit' } : { mode: 'custom', config: emptyModel() }
}
async function save() {
  await run(async () => { adopt(await saveAiSettings(form.value, revision.value)); status.value = '模型设置已保存；没有发送请求。' })
}
async function clear() {
  await run(async () => { adopt(await clearApiKeys()); status.value = '所有组密钥已清除，AI 已关闭。'; output.value = ''; usage.value = '' })
}
async function probe() {
  if (!consent.value || busy.value) return
  await run(async () => {
    const config = resolveModel(form.value, group.value)
    const controller = new AbortController()
    request.value = controller
    try {
      adopt(await saveAiSettings(form.value, revision.value))
      if (controller.signal.aborted) throw new AppError('REQUEST_CANCELLED', '已停止，未发送连接测试。')
      output.value = ''; usage.value = ''; status.value = '正在连接；这是一次可能计费的请求…'
      const { streamModel } = await import('../ai/adapter')
      for await (const event of streamModel(config, { messages: [{ role: 'user', content: '这是连接测试。请只回复“连接正常”。不要调用工具。' }], maxOutputTokens: 128 }, controller.signal)) {
        if (event.type === 'textDelta') output.value += event.text
        if (event.type === 'usage') usage.value = `输入 ${event.usage.inputTokens ?? '未提供'} · 输出 ${event.usage.outputTokens ?? '未提供'} · 总计 ${event.usage.totalTokens ?? '未提供'} tokens`
        if (event.type === 'completed') status.value = '测试正常结束。此结果仅适用于本次目标、协议和模型，不代表全部兼容。'
        if (event.type === 'failed') { error.value = describeFailure(event.error); status.value = '未完成；已显示内容仅供诊断，不作为完整回复。' }
      }
    } finally { request.value = undefined }
  })
}
onMounted(() => load(false))
onUnmounted(() => request.value?.abort())
</script>

<template>
  <section class="ai-settings" aria-label="模型与连接设置">
    <fieldset :disabled="busy || !ready" @input.capture="stopRequests()" @change.capture="stopRequests()">
      <div class="model-bar">
        <label class="check-line"><input v-model="form.enabled" type="checkbox">启用 AI</label>
        <label>配置组<select v-model="group"><option v-for="(label, key) in modelGroups" :key="key" :value="key">{{ label }}</option></select></label>
      </div>
      <label v-if="group !== 'dialogue'" class="model-line">配置方式<select :value="mode" @change="changeMode"><option value="inherit">整组继承对话配置</option><option value="custom">完整自定义配置</option></select></label>
      <template v-if="mode === 'custom' && selected">
        <label class="model-line">协议<select v-model="selected.protocol"><option v-for="(label, key) in protocols" :key="key" :value="key">{{ label }}</option></select></label>
        <label class="model-line">完整请求地址<input v-model="selected.endpointUrl" type="url" maxlength="2048" placeholder="https://…/chat/completions" spellcheck="false" autocomplete="off"></label>
        <div class="model-pair">
          <label>模型 ID<input v-model="selected.model" maxlength="200" placeholder="服务商的模型 ID" spellcheck="false" autocomplete="off"></label>
          <label>API 密钥<input v-model="selected.apiKey" type="password" maxlength="4096" spellcheck="false" autocomplete="off"></label>
        </div>
      </template>
      <p v-else>使用对话组的完整协议、地址、模型和密钥。自定义失败时不会自动改用其他组。</p>
    </fieldset>
    <div class="model-options"><p class="desk-note">密钥仅保存在本机，不随存档导出。</p>
      <details><summary>预设地址与密钥管理</summary>
        <div v-if="mode === 'custom' && selected" class="preset-buttons"><span>填入地址：</span><button v-for="(preset, id) in servicePresets" :key="id" type="button" :disabled="busy || !ready" @click="stopRequests(); selected.endpointUrl = preset[selected.protocol]">{{ preset.name }}</button></div>
        <p>同源网页、扩展或设备访问可能读取密钥。直连时服务商会收到请求；关闭 AI 不影响固定养成。</p>
        <button type="button" :disabled="busy" @click="load()">重新读取模型设置</button>
        <button type="button" :disabled="busy || !ready" @click="clear">清除所有 API 密钥</button>
      </details>
    </div>
    <div class="model-actions"><button type="button" class="primary" :disabled="busy || !ready" @click="save">保存模型设置</button>
      <button type="button" :aria-expanded="probeOpen" aria-controls="model-probe" :disabled="busy" @click="probeOpen = !probeOpen">测试连接</button><small>可能产生费用</small>
    </div>
    <div v-show="probeOpen" id="model-probe" class="probe-target">
      <h3>连接测试 · {{ modelGroups[group] }}</h3>
      <template v-if="target"><p>{{ protocols[target.protocol] }} · {{ target.model }}</p><p class="endpoint">{{ target.endpointUrl }}</p></template>
      <p v-else>启用 AI 并补齐所有自定义组后，可查看目标并测试。</p>
      <p class="desk-note">确认后先保存配置，再发送一条不含存档内容的固定消息，最多输出 128 tokens。停止不会免除已产生的费用。不会自动重试、换模型或查询模型目录。</p>
      <label class="check-line"><input v-model="consent" type="checkbox" :disabled="!target || busy">我确认目标与费用，发送一次测试请求</label>
      <button type="button" :disabled="busy || !consent || !target" @click="probe">发送一次连接测试</button>
      <button v-if="request" type="button" @click="request?.abort()">停止连接测试</button>
    </div>
    <RequestUsage />
    <p v-if="status" role="status">{{ status }}</p><p v-if="error" role="alert" class="error">{{ error }}</p>
    <pre v-if="output" class="probe-output" aria-label="测试回复">{{ output }}</pre><p v-if="usage">{{ usage }}</p>
  </section>
</template>
