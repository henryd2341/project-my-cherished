<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useGameStore } from '../application/store'
import { copyGarmentToDesign } from '../application/customDress'
import { equipGarment, purchasePreset } from '../application/wardrobe'
import { readGarment } from '../persistence/repository'
import { garmentPresets } from '../content/wardrobe/presets'
import type { Command, Garment } from '../domain/state'
import DaughterFigure from './DaughterFigure.vue'

const props=defineProps<{mode:'shop'|'owned';landscape:boolean}>()
const emit=defineEmits<{ copied: [id:string] }>()
const store=useGameStore(),owned=shallowRef<Garment[]>([])
const selectedId=ref(props.mode==='shop'?'berry-dress':store.run?.equippedGarmentId??'initial-dress')
const busy=ref(false),error=ref(''),notice=ref(''),expression=ref<'happy'|'calm'|'laugh'>('happy')
const choices=computed(()=>props.mode==='shop'?garmentPresets.filter(row=>row.price>0).map(row=>({garmentId:row.design.id,design:row.design})):owned.value)
const selected=computed(()=>choices.value.find(row=>row.garmentId===selectedId.value))
const hasSelected=computed(()=>!!store.run?.ownedGarments.includes(selectedId.value))
let intent:Command|undefined
watch(selectedId,()=>{intent=undefined;error.value='';notice.value=''})
async function load() {
  if(busy.value)return
  busy.value=true;error.value=''
  try {await store.refresh();if(store.run)owned.value=await Promise.all(store.run.ownedGarments.map(id=>readGarment(store.run!.runId,id)));intent=undefined}
  catch(failure){error.value=failure instanceof Error?failure.message:'无法读取衣橱。'}
  finally{busy.value=false}
}
async function apply() {
  if(!store.run||!selected.value||busy.value)return
  intent??={runId:store.run.runId,commandId:crypto.randomUUID(),expectedRevision:store.run.revision}
  busy.value=true;error.value='';notice.value=''
  try {
    const purchasing=props.mode==='shop'
    await store.apply(()=>purchasing?purchasePreset(intent!,selectedId.value,()=>props.landscape):equipGarment(intent!,selectedId.value,()=>props.landscape))
    intent=undefined
    notice.value=purchasing?'购买已保存；尚未穿上，请到「背包 → 衣橱」选择穿戴。':'穿戴已保存；没有消耗行动点或改变属性。'
  } catch(failure){error.value=failure instanceof Error?failure.message:'保存失败，旧衣保持不变。'}
  finally{busy.value=false}
}
async function copy() {
  if(!store.run || busy.value) return
  busy.value=true;error.value=''
  const cmd={runId:store.run.runId,commandId:crypto.randomUUID(),expectedRevision:store.run.revision}
  try {await store.apply(()=>copyGarmentToDesign(cmd,selectedId.value,()=>props.landscape));emit('copied',cmd.commandId)}
  catch(failure){error.value=failure instanceof Error?failure.message:'复制失败。'}
  finally{busy.value=false}
}
onMounted(load)
</script>

<template>
  <div class="wardrobe">
    <div class="garment-list" role="group" aria-label="选择成衣">
      <button v-for="row in choices" :key="row.garmentId" :data-garment="row.garmentId" :aria-pressed="selectedId===row.garmentId" :disabled="busy" @click="selectedId=row.garmentId">{{ row.design.name }}{{ row.design.revision > 1 ? ' · v'+row.design.revision : '' }}<small>{{ mode==='shop'?'300 币':store.run?.equippedGarmentId===row.garmentId?'正在穿着':'已拥有' }}</small></button>
    </div>
    <div v-if="selected" class="garment-preview">
      <DaughterFigure :design="selected.design" :name="store.run?.profile.daughterName" :expression="expression" />
      <div><h3>{{ selected.design.name }}</h3><p>{{ selected.design.description }}</p>
        <p v-if="!landscape">请转为横屏后购买或换穿。</p><p v-if="store.run?.pendingInteractionId">先结束或放弃未结算互动。</p>
        <p v-if="store.run?.phase==='review'">半年养成已结束，现在只可预览。</p>
        <div class="garment-actions"><button class="primary" :disabled="busy||!landscape||!!store.run?.pendingInteractionId||store.run?.phase==='review'||(mode==='shop'&&hasSelected)||(mode==='owned'&&store.run?.equippedGarmentId===selectedId)" @click="apply">{{ mode==='shop'?(hasSelected?'已经拥有':'购买 · 300 币'):'穿上这件' }}</button>
        <button v-if="mode==='owned'" :disabled="busy||!landscape||!!store.run?.pendingInteractionId||store.run?.phase==='review'" @click="copy">复制这件成衣改款</button></div>
        <label>预览表情<select v-model="expression"><option value="happy">微笑</option><option value="laugh">大笑</option><option value="calm">安静</option></select></label>
        <p class="muted">{{ mode==='shop' ? '试穿不扣费；买好后到「背包 → 衣橱」穿上。' : '当前是预览；选择其他款不会改变穿着。' }}</p>
      </div>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error">{{ error }}</p>
    <button :disabled="busy" @click="load">{{ mode==='shop' ? '重新读取货架' : '重新读取衣橱' }}</button>
  </div>
</template>

<style scoped>
.garment-list{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.garment-list button[aria-pressed=true]{border:2px solid var(--accent);background:#e1e8df}.garment-preview{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:center}.garment-preview .daughter-figure{height:440px;width:100%}@media(max-height:600px){.garment-preview .daughter-figure{height:320px}}
</style>
