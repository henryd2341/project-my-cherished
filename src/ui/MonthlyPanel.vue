<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ZodError } from 'zod'
import { useGameStore } from '../application/store'
import { choosePolicy, confirmSchedule, resolveCourse, skipSchool } from '../application/month'
import { courses, policies, type PolicyId, type SlotId } from '../content/courses'
import { abilities, specialties, npcNames, relationshipGrade } from '../content/rules'
import { windmillReview } from '../content/events'
import { exchangeReview } from '../content/bookExchange'
import { readHistory } from '../persistence/repository'
import type { Command, HistoryRecord, RunState } from '../domain/state'
import { courseArt } from './art'

const props = defineProps<{ landscape: boolean }>()
const store = useGameStore(), run = computed(() => store.run)
const selectedPolicy = ref<PolicyId | ''>(run.value?.policy ?? '')
const slots = ref<[SlotId, SlotId, SlotId]>(['rest', 'rest', 'rest'])
const busy = ref(false), error = ref('')
const completionHeading = ref<HTMLHeadingElement>()
const records = shallowRef<HistoryRecord[]>([])
const blocked = computed(() => busy.value || !props.landscape || !!run.value?.pendingInteractionId || run.value?.phase === 'review')
const totalPaid = computed(() => slots.value.filter(slot => slot !== 'rest').length * 100)
const groups = [...new Set(Object.values(courses).map(course => course.group))]
const currentRecords = computed(() => records.value.filter(row => row.monthIndex === run.value?.monthIndex && row.kind !== 'origin'))
const label = (slot: SlotId) => slot === 'rest' ? '排课休息' : specialties[slot]
let intent: { key: string; command: Command } | undefined
let panelOpen = true
onBeforeUnmount(() => { panelOpen = false })
watch(() => run.value?.phase, phase => {
  if (phase === 'free_action') completionHeading.value?.focus()
}, { flush: 'post' })

function report(failure: unknown) {
  error.value = failure instanceof ZodError ? failure.issues.map(issue => issue.message).join('；') : failure instanceof Error ? failure.message : '未能保存，请重试。'
}
async function finishPlanAndReadResults() {
  const current = run.value
  if (!current) return
  try {
    if (current.phase === 'studying' && current.monthPlan && props.landscape && !current.pendingInteractionId) {
      const { nextSlotIndex, slots } = current.monthPlan
      let revision = current.revision
      for (let slot = nextSlotIndex; panelOpen && slot < slots.length; slot++) {
        const command = { runId: current.runId, commandId: crypto.randomUUID(), expectedRevision: revision++ }
        await store.apply(() => resolveCourse(command, slot, () => props.landscape))
      }
    }
  } finally { records.value = await readHistory(current.runId) }
}
async function load() {
  if (busy.value) return
  busy.value = true; error.value = ''
  try {
    await store.refresh()
    selectedPolicy.value = run.value?.policy ?? ''; slots.value = ['rest', 'rest', 'rest']; intent = undefined
    await finishPlanAndReadResults()
  } catch (failure) { report(failure) } finally { busy.value = false }
}
async function act(key: string, work: (command: Command) => Promise<RunState>) {
  if (blocked.value || !run.value) return
  if (intent?.key !== key) intent = { key, command: { runId: run.value.runId, commandId: crypto.randomUUID(), expectedRevision: run.value.revision } }
  const command = intent.command
  busy.value = true; error.value = ''
  try {
    await store.apply(() => work(command)); intent = undefined
    await finishPlanAndReadResults()
  } catch (failure) { report(failure) } finally { busy.value = false }
}
function confirmPolicy() {
  const policy = selectedPolicy.value
  return act(`policy:${policy}`, command => choosePolicy(command, policy, () => props.landscape))
}
function confirmPlan() {
  const selected = [...slots.value]
  return act(`plan:${selected.join(',')}`, command => confirmSchedule(command, selected, () => props.landscape))
}
onMounted(load)
</script>

<template>
  <section v-if="run" class="monthly">
    <p v-if="!landscape">请转为横屏后安排课程。</p>
    <p v-if="run.pendingInteractionId">请先结算或放弃未结算互动，才能继续。</p>
    <template v-if="run.phase === 'month_setup'">
      <template v-if="!run.policyChosen">
        <div class="policy-setup"><img :src="courseArt('policy')" alt=""><div><h3>本月的教育方针</h3>
        <p v-if="run.policy">上月为{{ policies[run.policy].name }}；沿用也需要本月确认。</p>
        <label>教育方针<select v-model="selectedPolicy" :disabled="blocked"><option disabled value="">请选择一项</option><option v-for="(policy, id) in policies" :key="id" :value="id">{{ policy.name }}</option></select></label>
        <p v-if="selectedPolicy">{{ policies[selectedPolicy].description }}方针本月确认后不能更改，不会立即改写性格。</p>
        <button class="primary" :disabled="blocked || !selectedPolicy" @click="confirmPolicy">确认本月方针</button>
        </div></div>
      </template>
      <p v-else class="policy-chosen">本月方针已确认　<strong>{{ policies[run.policy!].name }}</strong></p>
      <fieldset :disabled="blocked || !run.policyChosen">
        <legend>课程安排</legend>
        <div class="course-cards"><label v-for="(slot, index) in slots" :key="index" class="course-card"><span class="slot-number">0{{ index+1 }}</span><img :src="courseArt(slot==='rest'?'rest':courses[slot].group)" alt=""><select v-model="slots[index]" :aria-label="`第 ${index + 1} 位`"><option value="rest">休息 · 免费</option><optgroup v-for="group in groups" :key="group" :label="group"><template v-for="(course, id) in courses" :key="id"><option v-if="course.group === group" :value="id">{{ specialties[id] }} · 100 币</option></template></optgroup></select></label></div>
        <p class="tuition">总学费 <strong>{{ totalPaid }} 币</strong></p>
        <p class="schedule-note">一次扣费，三项依次自动完成。确认后不能退款逃课；课程不消耗行动点。</p>
        <p v-if="run.money < totalPaid">金币不足，请减少课程或安排休息。</p>
        <div class="schedule-buttons"><button aria-describedby="skip-effect" @click="act('skip', command => skipSchool(command, () => props.landscape))">本月逃课</button><button class="primary" :disabled="run.money < totalPaid" @click="confirmPlan">确认安排 · {{ totalPaid }} 币</button></div>
        <small id="skip-effect">逃课：叛逆 +5、压力 −15，不收费，不获课程或休息收益，保留行动点。</small>
      </fieldset>
    </template>
    <template v-else-if="run.phase === 'studying'">
      <h3>学院 · 本月学习</h3>
      <p>方针：{{ policies[run.policy!].name }}。学费 {{ run.monthPlan!.totalPaid }} 币已扣除。</p>
      <ol class="slots"><li v-for="(slot, index) in run.monthPlan!.slots" :key="index">{{ label(slot) }} · {{ index < run.monthPlan!.nextSlotIndex ? '已保存' : index === run.monthPlan!.nextSlotIndex ? '下一位' : '待进行' }}</li></ol>
      <p role="status">已完成 {{ run.monthPlan!.nextSlotIndex }} / 3 项。{{ busy ? '正在保存本月进度…' : '剩余安排将从下一项继续。' }}</p>
    </template>
    <template v-else-if="run.phase === 'free_action'">
      <h3 ref="completionHeading" tabindex="-1">本月安排已完成</h3>
      <p>{{ run.skippedSchool ? '这个月选择了逃课。' : '三个课程位的结果都已保存。' }}剩余行动点 {{ run.actionPoints }}。</p>
    </template>
    <template v-else>
      <h3>光辉历 1588 年 9 月 — 1589 年 2 月</h3>
      <p>这半年已经结束。以下保留实际保存的状态与经历，不续演未完成的故事。仍可回看、设置和读档。</p>
      <h3>{{ run.profile.daughterName }} · 10 岁</h3><p>{{ run.daughter.personality }}</p>
      <dl class="stats"><dt>金币</dt><dd>{{ run.money }}</dd><dt>压力／心情</dt><dd>{{ run.daughter.stress }} / {{ run.daughter.mood }}</dd><dt>善恶／叛逆</dt><dd>{{ run.daughter.goodness }} / {{ run.daughter.rebelliousness }}</dd><template v-for="(name, id) in abilities" :key="id"><dt>{{ name }}</dt><dd>{{ run.daughter.abilities[id] }}</dd></template></dl>
      <details><summary>十六项专业熟练度</summary><dl class="stats"><template v-for="(name, id) in specialties" :key="id"><dt>{{ name }}</dt><dd>{{ run.daughter.specialties[id] }}</dd></template></dl></details>
      <h3>关系</h3><dl class="stats"><dt>亲子感情</dt><dd>{{ run.daughter.parentBond }} · {{ relationshipGrade(run.daughter.parentBond, true) }} {{ run.daughter.parentBondNotes }}</dd><template v-for="(name, id) in npcNames" :key="id"><dt>{{ name }}</dt><dd>{{ run.relationships[id].affection }} · {{ relationshipGrade(run.relationships[id].affection) }} {{ run.relationships[id].notes }}</dd></template></dl>
      <h3>事件进展与未解决事项</h3><p>{{ windmillReview(run) }}</p>
      <p>{{ exchangeReview(run) }}</p>
    </template>
    <h3 v-if="run.phase === 'review' || currentRecords.length">{{ run.phase === 'review' ? '半年经历' : '本月已保存的结果' }}</h3>
    <article v-for="record in run.phase === 'review' ? records : currentRecords" :key="record.recordId"><h4>第 {{ record.monthIndex + 1 }} 月 · {{ record.title }}</h4><p class="record-text">{{ record.text }}</p></article>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button v-if="run.phase === 'studying'" class="primary" :disabled="blocked" @click="load">继续本月安排</button>
    <button v-else :disabled="busy" @click="load">重新读取本月进度</button>
  </section>
</template>

<style scoped>
.monthly fieldset{border:0;padding:0;margin:0}.monthly legend{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.slots{padding-left:24px}.slots li{margin:8px 0}.record-text{white-space:pre-line}.monthly article{border-top:1px solid #ddd1be;margin-top:20px;padding-top:4px}.monthly h3{margin-top:24px}
</style>
