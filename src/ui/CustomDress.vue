<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useGameStore } from '../application/store'
import { submitGarmentDesign, previewDressBlock, requestDress, requestPartEdit, purchaseDesign, type DressCandidate } from '../application/customDress'
import { resolveModel } from '../ai/settings'
import { AppError } from '../domain/errors'
import { stopRequests } from '../ai/requestLifetime'
import { loadAiSettings } from '../persistence/ai-settings'
import { captureSave } from '../persistence/saves'
import type { GarmentDesign } from '../domain/garment'
import { partIds, partNames, type PartId } from '../content/wardrobe/pose'
import DaughterFigure from './DaughterFigure.vue'
const props = defineProps<{ landscape: boolean; initialDesign?: string }>()
const store = useGameStore(), description = ref(''), selected = ref(props.initialDesign ?? ''), designs = shallowRef<GarmentDesign[]>([]), bought = ref<string[]>([])
const candidate = shallowRef<DressCandidate>(), busy = ref(false), generating = ref(false), error = ref(''), notice = ref(''), target = ref('')
const displayedSettings = ref<number>(), configError = ref('')
const design = computed(() => designs.value.find(d => d.id === selected.value))
const parts = ref<PartId[]>([]), instruction = ref('')
const pasted = ref('')
function previewPasted() { return act(async()=>{
  candidate.value=undefined
  candidate.value=await previewDressBlock(command(),pasted.value,()=>props.landscape)
}) }
watch(pasted,()=>{candidate.value=undefined})
function toggle(id: PartId) { parts.value = parts.value.includes(id) ? parts.value.filter(p => p !== id) : [...parts.value, id] }
watch(selected, () => { parts.value = []; instruction.value = ''; if (candidate.value?.edit) candidate.value = undefined })
function edit() { return act(async () => {
  generating.value = true; candidate.value = undefined
  candidate.value = await requestPartEdit(command(), { designId: design.value!.id, baseRevision: design.value!.revision, selected: parts.value }, instruction.value, () => props.landscape, fetch, displayedSettings.value)
}) }
const locked = computed(() => busy.value || !props.landscape || !!store.run?.pendingInteractionId || store.run?.phase === 'review')
const command = () => ({ runId: store.run!.runId, expectedRevision: store.run!.revision, commandId: crypto.randomUUID() })
async function load() {
  const data = await captureSave(store.run!.runId)
  designs.value = [...new Map(data.designs.sort((a,b) => a.design.revision-b.design.revision).map(row => [row.design.id, row.design])).values()]
  bought.value = data.garments.flatMap(g => g.source.kind === 'custom' ? [g.source.designId + ':' + g.source.revision] : [])
  if (!designs.value.some(d => d.id === selected.value)) selected.value = designs.value[0]?.id ?? ''
  try {
    const settings = await loadAiSettings(), model = resolveModel(settings.settings, 'clothing')
    displayedSettings.value = settings.revision
    configError.value = ''
    target.value = model.protocol + ' · ' + model.model + ' · ' + model.endpointUrl
  } catch (failure) {
    target.value = ''; displayedSettings.value = undefined
    configError.value = failure instanceof AppError && failure.code === 'AI_DISABLED' ? '' : failure instanceof Error ? failure.message : '无法读取服装模型设置。'
  }
}
async function act(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await action() } catch (failure) { error.value = failure instanceof Error ? failure.message : '定制未完成。' }
  finally { generating.value = false; try { await store.refresh(); await load() } catch { error.value ||= '读取定制进度失败，请重新打开。' } finally { busy.value = false } }
}
function generate() { return act(async () => {
  generating.value = true; candidate.value = undefined
  candidate.value = await requestDress(command(), description.value, () => props.landscape, fetch, displayedSettings.value)
}) }
function accept() { return act(async () => {
  await store.apply(() => submitGarmentDesign.execute(command(), candidate.value!, () => props.landscape))
  selected.value = candidate.value!.design.id; candidate.value = undefined; notice.value = '设计已保存，还未购买。'
}) }
function buy() { return act(async () => {
  await store.apply(() => purchaseDesign(command(), design.value!.id, design.value!.revision, () => props.landscape))
  notice.value = '成衣已加入衣橱；可在「背包 → 衣橱」穿上。'
}) }
function downloadDesign(d: GarmentDesign) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url; link.download = `dress-${d.id}-v${d.revision}.json`; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
onMounted(() => { void load().catch(() => { error.value = '无法读取定制设计。' }) })
onUnmounted(() => { if (generating.value) stopRequests(store.run?.runId, false) })
watch(() => props.landscape, flag => { if (!flag && generating.value) stopRequests(store.run?.runId, false) })
</script>
<template>
  <div class="custom-dress">
    <h3>定制成衣 <small>500 币／件</small></h3>
    <label>想做怎样的裙子？<textarea v-model="description" maxlength="4000" rows="2" placeholder="例如：方领短袖，裙摆两侧有深蓝色褶片" :disabled="busy" /></label>
    <p v-if="target" class="muted">服装模型：{{ target }}。生成调用一次，可能产生 API 费用，不扣游戏金币或行动点。</p>
    <p v-else-if="configError" role="alert" class="error">{{ configError }}</p>
    <p v-else>请到「设置 → 模型与连接设置」启用并配置服装模型。</p>
    <button v-if="generating" @click="stopRequests(store.run!.runId)">停止生成设计</button>
    <button v-else :disabled="locked || !target || !description.trim()" @click="generate">生成设计预览</button>
    <details class="paste-design"><summary>已有 AI 输出？粘贴 JSON 试穿</summary>
      <label>服装 JSON 或 Markdown 代码块<textarea v-model="pasted" rows="4" maxlength="2097152" :disabled="busy" spellcheck="false"></textarea></label>
      <button :disabled="locked || !pasted.trim()" @click="previewPasted">本地试穿</button>
    </details>
    <section v-if="candidate && !candidate.edit" aria-label="候选设计">
      <h3>{{ candidate.design.name }} · 候选</h3><DaughterFigure :design="candidate.design" /><p>{{ candidate.design.description }}</p>
      <button class="primary" :disabled="locked" @click="accept">接受设计，不购买</button><button :disabled="busy" @click="candidate = undefined">放弃候选</button>
    </section>
    <section v-if="design" aria-label="已接受的设计">
      <label>我的设计<select v-model="selected" :disabled="busy || !!candidate"><option v-for="d in designs" :key="d.id" :value="d.id">{{ d.name }} · v{{ d.revision }}</option></select></label>
      <button @click="downloadDesign(design)">导出设计 JSON</button>
      <div v-if="candidate?.edit" role="region" aria-label="改款前后比较">
        <h3>{{ candidate.edit.selected.map(id => partNames[id]).join('、') }} · 修改预览</h3>
        <div class="compare"><figure><figcaption>修改前 · v{{ design.revision }}</figcaption><DaughterFigure :design="design" /></figure>
          <figure><figcaption>修改后 · 待应用</figcaption><DaughterFigure :design="candidate.design" /></figure></div>
        <button class="primary" :disabled="locked" @click="accept">应用改款，不购买</button><button :disabled="busy" @click="candidate = undefined">放弃修改</button>
      </div>
      <template v-else>
        <DaughterFigure :design="design" :selectable="!locked && !candidate" @pick="toggle" /><p>{{ design.description }}</p>
        <fieldset :disabled="locked || !!candidate"><legend>修改部件 · 可点立绘或多选</legend>
          <button v-for="id in partIds" :key="id" :aria-pressed="parts.includes(id)" @click="toggle(id)">{{ partNames[id] }}</button>
          <button @click="parts = [...new Set([...parts, 'leftSleeve', 'rightSleeve'] as PartId[])]">选中双袖</button>
          <label>局部修改要求<textarea v-model="instruction" rows="2" maxlength="4000" placeholder="例如：把选中的袖子缩短到肘部" /></label>
          <button :disabled="!target || !parts.length || !instruction.trim()" @click="edit">生成局部修改预览</button>
        </fieldset>
      </template>
      <button class="primary" :disabled="locked || !!candidate || bought.includes(design.id+':'+design.revision)" @click="buy">{{ bought.includes(design.id+':'+design.revision) ? '此版本已购入' : '购买这版成衣 · 500 币' }}</button>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error">{{ error }}</p>
  </div>
</template>
<style scoped>
.custom-dress .daughter-figure{display:block;width:100%;height:min(52vh,420px)}.custom-dress section{border-top:1px solid #ddd1be;margin-top:1rem;padding-top:1rem}.custom-dress p{overflow-wrap:anywhere}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:.5rem}.compare figure{margin:0;min-width:0;text-align:center}.custom-dress fieldset{margin-block:.8rem}.custom-dress [aria-pressed=true]{background:var(--accent);color:white}
.paste-design{margin-block:.85rem}.paste-design summary{cursor:pointer}.paste-design[open] summary{margin-bottom:.5rem}
</style>
